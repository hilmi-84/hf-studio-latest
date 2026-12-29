import {
  normalizeWorkspaceLayout,
  setWorkspaceLayoutCookie,
} from '../middleware/auth.js';
import {
  DEFAULT_WORKSPACE_SORT,
  createFolder,
  createProject,
  deleteFolder,
  duplicateFolder,
  duplicateProject,
  duplicateProjectsBatch,
  emptyUserTrash,
  formatProjectUrl,
  getProjectByIdentifier,
  getProjectForEditor,
  listUserFolders,
  listUserProjects,
  moveFolder,
  moveFoldersBatch,
  moveProject,
  moveProjectsBatch,
  normalizeWorkspaceSort,
  permanentlyDeleteFolder,
  permanentlyDeleteProject,
  permanentlyDeleteTrashBatch,
  renameFolder,
  renameProject,
  restoreFolder,
  restoreProject,
  restoreTrashBatch,
  saveProjectDocument,
  searchWorkspace,
  trashFolder,
  trashProject,
  trashProjectsBatch,
} from '../services/projectService.js';

function respondError(res, err) {
  const status = typeof err.status === 'number' ? err.status : 500;
  res.status(status).json({
    error: err.message || 'Request failed.',
    code: err.code || 'PROJECT_ERROR',
    ...(err.details ? { details: err.details } : {}),
  });
}

export function apiListProjects(req, res) {
  try {
    const rawView = typeof req.query.view === 'string' ? req.query.view.trim() : '';
    const folderId = typeof req.query.folderId === 'string' && req.query.folderId.trim()
      ? req.query.folderId.trim()
      : null;
    const view = rawView === 'trash'
      ? 'trash'
      : rawView === 'recent'
        ? 'recent'
        : (rawView === 'folder' || folderId)
          ? 'folder'
          : 'all';
    const search = typeof req.query.q === 'string' ? req.query.q : '';
    const rawSort = typeof req.query.sort === 'string' ? req.query.sort.trim() : '';
    const rawOrder = typeof req.query.order === 'string' ? req.query.order.trim() : '';
    const sort = view === 'recent'
      ? 'recent'
      : view === 'trash'
        ? 'trashed'
        : normalizeWorkspaceSort(rawSort || DEFAULT_WORKSPACE_SORT, rawOrder);
    const order = view === 'recent' || view === 'trash' ? 'desc' : '';
    const rawLimit = req.query.limit !== undefined ? Number(req.query.limit) : null;
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(50, rawLimit) : null;

    const rawProduct = typeof req.query.product === 'string' ? req.query.product.trim() : '';
    const product = rawProduct || null;

    const result = searchWorkspace({
      userId: req.auth.user.id,
      view,
      folderId,
      search,
      product,
      sort,
      order,
      limit,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      projects: result.projects,
      folders: result.folders,
      scope: result.scope,
      count: result.projects.length,
    });
  } catch (err) {
    respondError(res, err);
  }
}

export function apiCreateProject(req, res) {
  try {
    const project = createProject({
      userId: req.auth.user.id,
      title: req.body?.title || 'Untitled',
      folderId: req.body?.folderId || null,
      template: req.body?.template === 'showcase' ? 'showcase' : 'blank',
      product: req.body?.product,
      idempotencyKey: req.body?.idempotencyKey || '',
    });
    res.status(201).json({
      project,
      editorUrl: formatProjectUrl(project.id),
    });
  } catch (err) {
    respondError(res, err);
  }
}

export function apiGetProject(req, res) {
  try {
    const payload = getProjectForEditor({
      userId: req.auth.user.id,
      slug: req.params.slug,
    });
    const document = typeof payload.serializedDocumentJson === 'string'
      ? JSON.parse(payload.serializedDocumentJson.replace(/\\u003c/g, '<'))
      : JSON.parse(payload.engine.serializeDocument(payload.doc.id));
    res.status(200).json({
      project: payload.project,
      document,
    });
  } catch (err) {
    respondError(res, err);
  }
}

export function apiSaveProjectDocument(req, res) {
  try {
    const { expectedRevision, snapshot } = req.body || {};
    const saved = saveProjectDocument({
      userId: req.auth.user.id,
      slug: req.params.slug,
      expectedRevision,
      snapshot,
    });
    res.status(200).json(saved);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiUpdateProject(req, res) {
  try {
    const userId = req.auth.user.id;
    const { slug } = req.params;
    let project = getProjectByIdentifier(userId, slug);
    if (!project) {
      res.status(404).json({ error: 'Project not found.', code: 'PROJECT_NOT_FOUND' });
      return;
    }

    if (typeof req.body?.title === 'string') {
      project = renameProject({ userId, id: project.id, title: req.body.title });
    }
    if ('folderId' in (req.body || {})) {
      project = moveProject({ userId, id: project.id, folderId: req.body.folderId || null });
    }
    res.status(200).json({ project });
  } catch (err) {
    respondError(res, err);
  }
}

export function apiMoveProjectsBatch(req, res) {
  try {
    const rawIds = Array.isArray(req.body?.projectIds) ? req.body.projectIds : [];
    const folderId = req.body?.folderId === undefined || req.body?.folderId === null || req.body?.folderId === ''
      ? null
      : String(req.body.folderId);
    const result = moveProjectsBatch({
      userId: req.auth.user.id,
      projectIds: rawIds,
      folderId,
    });
    res.status(200).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiDuplicateProjectsBatch(req, res) {
  try {
    const projectIds = Array.isArray(req.body?.projectIds) ? req.body.projectIds : [];
    const folderIds = Array.isArray(req.body?.folderIds) ? req.body.folderIds : [];
    const result = duplicateProjectsBatch({
      userId: req.auth.user.id,
      projectIds,
      folderIds,
    });
    res.status(201).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiTrashProjectsBatch(req, res) {
  try {
    const projectIds = Array.isArray(req.body?.projectIds) ? req.body.projectIds : [];
    const folderIds = Array.isArray(req.body?.folderIds) ? req.body.folderIds : [];
    const result = trashProjectsBatch({
      userId: req.auth.user.id,
      projectIds,
      folderIds,
    });
    res.status(200).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiRestoreTrashBatch(req, res) {
  try {
    const projectIds = Array.isArray(req.body?.projectIds) ? req.body.projectIds : [];
    const folderIds = Array.isArray(req.body?.folderIds) ? req.body.folderIds : [];
    const result = restoreTrashBatch({
      userId: req.auth.user.id,
      projectIds,
      folderIds,
    });
    res.status(200).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiDeleteTrashBatch(req, res) {
  try {
    const projectIds = Array.isArray(req.body?.projectIds) ? req.body.projectIds : [];
    const folderIds = Array.isArray(req.body?.folderIds) ? req.body.folderIds : [];
    const result = permanentlyDeleteTrashBatch({
      userId: req.auth.user.id,
      projectIds,
      folderIds,
      requireTrashed: true,
    });
    res.status(200).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiDuplicateProject(req, res) {
  try {
    const project = duplicateProject({
      userId: req.auth.user.id,
      slug: req.params.slug,
    });
    res.status(201).json({
      project,
      editorUrl: formatProjectUrl(project.id),
    });
  } catch (err) {
    respondError(res, err);
  }
}

export function apiTrashProject(req, res) {
  try {
    const project = trashProject({
      userId: req.auth.user.id,
      slug: req.params.slug,
    });
    res.status(200).json({ project });
  } catch (err) {
    respondError(res, err);
  }
}

export function apiRestoreProject(req, res) {
  try {
    const project = restoreProject({
      userId: req.auth.user.id,
      slug: req.params.slug,
    });
    res.status(200).json({ project });
  } catch (err) {
    respondError(res, err);
  }
}

export function apiDeleteProjectPermanently(req, res) {
  try {
    const isForced = req.query.force === 'true';
    const result = permanentlyDeleteProject({
      userId: req.auth.user.id,
      slug: req.params.slug,
      requireTrashed: !isForced,
      forced: isForced,
    });
    res.status(200).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiEmptyTrash(req, res) {
  try {
    const result = emptyUserTrash({ userId: req.auth.user.id });
    res.status(200).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiListFolders(req, res) {
  try {
    const folders = listUserFolders(req.auth.user.id);
    res.status(200).json({ folders, count: folders.length });
  } catch (err) {
    respondError(res, err);
  }
}

export function apiCreateFolder(req, res) {
  try {
    const folder = createFolder({
      userId: req.auth.user.id,
      name: req.body?.name,
      parentId: req.body?.parentId || null,
    });
    res.status(201).json({ folder });
  } catch (err) {
    respondError(res, err);
  }
}

export function apiMoveFoldersBatch(req, res) {
  try {
    const folderIds = Array.isArray(req.body?.folderIds) ? req.body.folderIds : [];
    const projectIds = Array.isArray(req.body?.projectIds) ? req.body.projectIds : [];
    const rawParent = req.body?.parentId !== undefined ? req.body.parentId : req.body?.folderId;
    const parentId = rawParent === undefined || rawParent === null || String(rawParent).trim() === ''
      ? null
      : String(rawParent).trim();
    const result = moveFoldersBatch({
      userId: req.auth.user.id,
      folderIds,
      projectIds,
      parentId,
    });
    res.status(200).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiUpdateFolder(req, res) {
  try {
    const userId = req.auth.user.id;
    const folderId = req.params.id;
    let folder = null;

    if (typeof req.body?.name === 'string') {
      folder = renameFolder({ userId, folderId, name: req.body.name });
    }
    if ('parentId' in (req.body || {})) {
      folder = moveFolder({ userId, folderId, parentId: req.body.parentId || null });
    }
    if (!folder) {
      res.status(400).json({ error: 'No valid folder update fields supplied.', code: 'EMPTY_UPDATE' });
      return;
    }
    res.status(200).json({ folder });
  } catch (err) {
    respondError(res, err);
  }
}

export function apiDuplicateFolder(req, res) {
  try {
    const folder = duplicateFolder({
      userId: req.auth.user.id,
      folderId: req.params.id,
    });
    res.status(201).json({ folder });
  } catch (err) {
    respondError(res, err);
  }
}

export function apiTrashFolder(req, res) {
  try {
    const result = trashFolder({
      userId: req.auth.user.id,
      folderId: req.params.id,
    });
    res.status(200).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiRestoreFolder(req, res) {
  try {
    const result = restoreFolder({
      userId: req.auth.user.id,
      folderId: req.params.id,
    });
    res.status(200).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiDeleteFolder(req, res) {
  try {
    const permanent = req.query.permanent === 'true' || req.query.mode === 'permanent';
    if (permanent) {
      const isForced = req.query.force === 'true';
      const result = permanentlyDeleteFolder({
        userId: req.auth.user.id,
        folderId: req.params.id,
        requireTrashed: !isForced,
        forced: isForced,
      });
      res.status(200).json(result);
      return;
    }
    const result = deleteFolder({
      userId: req.auth.user.id,
      folderId: req.params.id,
    });
    res.status(200).json(result);
  } catch (err) {
    respondError(res, err);
  }
}

export function apiSetWorkspaceLayout(req, res) {
  const layout = normalizeWorkspaceLayout(req.body?.layout);
  if (!layout) {
    res.status(400).json({
      error: 'Invalid layout mode. Expected "grid" or "list".',
      code: 'INVALID_WORKSPACE_LAYOUT',
    });
    return;
  }
  setWorkspaceLayoutCookie(res, req, layout);
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({ layout });
}
