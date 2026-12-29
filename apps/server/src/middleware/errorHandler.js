export function notFoundHandler(req, res) {
  if (req.originalUrl.startsWith('/api/')) {
    res.status(404).json({ error: 'API endpoint not found' });
    return;
  }

  res.status(404).render('pages/not-found', {
    title: '404 — HF Frame',
    path: req.originalUrl,
  });
}

export function errorHandler(err, req, res, _next) {
  const statusCode = typeof err.status === 'number' ? err.status : 500;
  const message =
    process.env.NODE_ENV === 'production' && statusCode >= 500
      ? 'Internal server error'
      : err.message || 'Internal server error';

  if (req.originalUrl.startsWith('/api/')) {
    res.status(statusCode).json({
      error: message,
      code: err.code || (statusCode >= 500 ? 'INTERNAL_ERROR' : 'REQUEST_ERROR'),
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }

  res.setHeader('Cache-Control', 'no-store');
  res.status(statusCode).render('pages/forbidden', {
    title: `${statusCode} — HF Frame`,
    heading: statusCode === 403 ? 'Access Denied' : `Error ${statusCode}`,
    message,
    backUrl: req.auth ? '/files/recent' : '/',
    backLabel: req.auth ? 'Back to Workspace' : 'Back to Home',
  });
}
