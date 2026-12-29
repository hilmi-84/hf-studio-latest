import { initDropdowns, initCustomSelects } from '../components/dropdown.js';
import { initFolderTree } from '../components/folderTree.js';
import { initWorkspaceSearch } from '../components/workspaceSearch.js';

function bootstrapDropdownSystem() {
  initDropdowns();
  initCustomSelects();
  initFolderTree();
  initWorkspaceSearch();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrapDropdownSystem);
} else {
  bootstrapDropdownSystem();
}
