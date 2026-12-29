import zlib from 'node:zlib';

const COMPRESSIBLE_CONTENT_TYPE_RE = /^(?:text\/(?:html|css|plain|javascript|xml|csv)|application\/(?:javascript|x-javascript|json|manifest\+json|xml)|image\/svg\+xml)(?:\s*;|$)/i;
const MIN_COMPRESS_BYTES = 1024;
const BROTLI_OPTIONS = {
  params: {
    [zlib.constants.BROTLI_PARAM_QUALITY]: 4,
  },
};
const GZIP_OPTIONS = {
  level: 6,
};

function parseQuality(paramText) {
  if (!paramText) return 1;
  const match = /(?:^|;)\s*q\s*=\s*([0-9]+(?:\.[0-9]+)?)/i.exec(paramText);
  if (!match) return 1;
  const val = Number(match[1]);
  return Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0;
}

function negotiateEncoding(acceptEncodingHeader) {
  if (typeof acceptEncodingHeader !== 'string' || !acceptEncodingHeader.trim()) {
    return null;
  }
  let brQ = 0;
  let gzipQ = 0;
  let starQ = 0;
  const parts = acceptEncodingHeader.split(',');
  for (const part of parts) {
    const [rawName, ...rest] = part.trim().split(';');
    const name = (rawName || '').trim().toLowerCase();
    const q = parseQuality(rest.join(';'));
    if (name === 'br') brQ = Math.max(brQ, q);
    else if (name === 'gzip') gzipQ = Math.max(gzipQ, q);
    else if (name === '*') starQ = Math.max(starQ, q);
  }
  const effBr = brQ > 0 ? brQ : starQ;
  const effGzip = gzipQ > 0 ? gzipQ : starQ;
  if (effBr >= effGzip && effBr > 0) return 'br';
  if (effGzip > 0) return 'gzip';
  return null;
}

function appendVaryAcceptEncoding(res) {
  const existing = res.getHeader('Vary');
  if (!existing) {
    res.setHeader('Vary', 'Accept-Encoding');
    return;
  }
  const value = Array.isArray(existing) ? existing.join(', ') : String(existing);
  const tokens = value.split(',').map((t) => t.trim().toLowerCase());
  if (!tokens.includes('accept-encoding') && !tokens.includes('*')) {
    res.setHeader('Vary', `${value}, Accept-Encoding`);
  }
}

function weakenETag(res) {
  const etag = res.getHeader('ETag');
  if (typeof etag === 'string' && etag.startsWith('"')) {
    res.setHeader('ETag', `W/${etag}`);
  }
}

function shouldCompressResponse(req, res) {
  if (req.method !== 'GET') return false;
  if (res.headersSent) return false;
  if (res.statusCode === 204 || res.statusCode === 304) return false;
  if (res.getHeader('Content-Encoding')) return false;
  if (res.getHeader('Content-Range')) return false;
  const cacheControl = String(res.getHeader('Cache-Control') || '');
  if (/\bno-transform\b/i.test(cacheControl)) return false;
  const contentType = String(res.getHeader('Content-Type') || '');
  return COMPRESSIBLE_CONTENT_TYPE_RE.test(contentType);
}

function normalizeChunk(chunk, encoding) {
  if (chunk === undefined || chunk === null) return null;
  if (Buffer.isBuffer(chunk)) return chunk;
  if (chunk instanceof Uint8Array) return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  return Buffer.from(String(chunk), typeof encoding === 'string' ? encoding : 'utf8');
}

function compressBuffer(buf, method, callback) {
  if (method === 'br') {
    zlib.brotliCompress(buf, BROTLI_OPTIONS, callback);
  } else {
    zlib.gzip(buf, GZIP_OPTIONS, callback);
  }
}

/**
 * Lightweight zero-dependency HTTP compression middleware using Node's built-in zlib.
 * Prefers Brotli (`br`, quality 4) then gzip (level 6) for compressible text responses >= 1 KB.
 */
export function compressionMiddleware() {
  return function compress(req, res, next) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }

    const negotiated = negotiateEncoding(req.headers['accept-encoding']);
    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);

    let decided = false;
    let stream = null;
    let streamEnded = false;
    let bufferedChunks = [];
    let bufferedLength = 0;

    res.on('close', () => {
      if (stream && !streamEnded) {
        stream.destroy();
      }
    });

    function ensureVaryIfCompressible() {
      const contentType = String(res.getHeader('Content-Type') || '');
      if (COMPRESSIBLE_CONTENT_TYPE_RE.test(contentType)) {
        appendVaryAcceptEncoding(res);
      }
    }

    function activateStream() {
      if (decided) return;
      decided = true;
      ensureVaryIfCompressible();
      if (!negotiated || !shouldCompressResponse(req, res)) {
        return;
      }
      const rawLength = res.getHeader('Content-Length');
      if (rawLength !== undefined && Number.isFinite(Number(rawLength)) && Number(rawLength) < MIN_COMPRESS_BYTES) {
        return;
      }

      res.setHeader('Content-Encoding', negotiated);
      res.removeHeader('Content-Length');
      res.removeHeader('Accept-Ranges');
      weakenETag(res);

      stream = negotiated === 'br'
        ? zlib.createBrotliCompress(BROTLI_OPTIONS)
        : zlib.createGzip(GZIP_OPTIONS);

      stream.on('data', (chunk) => {
        if (!origWrite(chunk)) {
          stream.pause();
          res.once('drain', () => {
            if (!streamEnded) stream.resume();
          });
        }
      });
      stream.on('drain', () => {
        if (!res.writableEnded) res.emit('drain');
      });
      stream.on('end', () => {
        streamEnded = true;
        origEnd();
      });
      stream.on('error', () => {
        streamEnded = true;
        if (!res.writableEnded) {
          origEnd();
        }
      });
    }

    res.write = function patchedWrite(chunk, encoding, callback) {
      if (!decided) {
        const buf = normalizeChunk(chunk, encoding);
        if (!negotiated || !shouldCompressResponse(req, res)) {
          decided = true;
          ensureVaryIfCompressible();
          return origWrite(chunk, encoding, callback);
        }
        const knownLen = res.getHeader('Content-Length');
        if (knownLen !== undefined && Number.isFinite(Number(knownLen))) {
          if (Number(knownLen) < MIN_COMPRESS_BYTES) {
            decided = true;
            ensureVaryIfCompressible();
            return origWrite(chunk, encoding, callback);
          }
          activateStream();
        } else {
          if (buf) {
            bufferedChunks.push(buf);
            bufferedLength += buf.length;
          }
          if (bufferedLength >= MIN_COMPRESS_BYTES) {
            activateStream();
            const pending = bufferedChunks;
            bufferedChunks = [];
            bufferedLength = 0;
            for (const c of pending) {
              stream.write(c);
            }
          }
          if (typeof encoding === 'function') encoding();
          else if (typeof callback === 'function') callback();
          return true;
        }
      }

      if (stream) {
        return stream.write(chunk, encoding, callback);
      }
      return origWrite(chunk, encoding, callback);
    };

    res.end = function patchedEnd(chunk, encoding, callback) {
      const cb = typeof chunk === 'function'
        ? chunk
        : (typeof encoding === 'function' ? encoding : callback);
      const dataChunk = typeof chunk === 'function' ? null : chunk;

      if (stream) {
        if (dataChunk !== null && dataChunk !== undefined) {
          stream.end(dataChunk, typeof encoding === 'string' ? encoding : undefined, cb);
        } else {
          stream.end(cb);
        }
        return res;
      }

      if (!decided) {
        decided = true;
        ensureVaryIfCompressible();
        const tail = normalizeChunk(dataChunk, encoding);
        if (tail) {
          bufferedChunks.push(tail);
          bufferedLength += tail.length;
        }

        if (negotiated && shouldCompressResponse(req, res) && bufferedLength >= MIN_COMPRESS_BYTES) {
          const fullBuf = bufferedChunks.length === 1 ? bufferedChunks[0] : Buffer.concat(bufferedChunks);
          bufferedChunks = [];
          bufferedLength = 0;
          compressBuffer(fullBuf, negotiated, (err, compressed) => {
            if (err || !compressed || res.writableEnded) {
              if (!res.writableEnded) origEnd(fullBuf, cb);
              return;
            }
            if (compressed.length >= fullBuf.length) {
              origEnd(fullBuf, cb);
              return;
            }
            res.setHeader('Content-Encoding', negotiated);
            res.setHeader('Content-Length', String(compressed.length));
            weakenETag(res);
            origEnd(compressed, cb);
          });
          return res;
        }

        if (bufferedChunks.length > 0) {
          const fullBuf = bufferedChunks.length === 1 ? bufferedChunks[0] : Buffer.concat(bufferedChunks);
          bufferedChunks = [];
          bufferedLength = 0;
          return origEnd(fullBuf, cb);
        }
        return origEnd(cb);
      }

      return origEnd(chunk, encoding, callback);
    };

    next();
  };
}
