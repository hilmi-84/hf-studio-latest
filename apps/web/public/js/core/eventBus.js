export function createEventBus() {
  const listeners = new Map();

  function on(eventName, handler) {
    if (!listeners.has(eventName)) {
      listeners.set(eventName, new Set());
    }
    listeners.get(eventName).add(handler);
    return () => off(eventName, handler);
  }

  function off(eventName, handler) {
    const bucket = listeners.get(eventName);
    if (bucket) {
      bucket.delete(handler);
    }
  }

  function emit(eventName, payload) {
    const bucket = listeners.get(eventName);
    if (!bucket) return;
    for (const handler of bucket) {
      handler(payload);
    }
  }

  return { on, off, emit };
}
