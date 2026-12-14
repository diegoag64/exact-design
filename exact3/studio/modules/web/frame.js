// The Studio service supplies either a preview bridge URL or a direct web URL.
// A scripted frame with allow-same-origin must never share Studio's origin.
function previewURL(value) {
  if (!URL.canParse(value)) return null;
  const url = new URL(value);
  if (!['http:', 'https:'].includes(url.protocol) || url.origin === location.origin ||
      url.username || url.password) return null;
  return url;
}

export function mountFrame(node, send) {
  let frame, origin, current;
  const message = (event) => {
    if (frame?.isConnected && event.source === frame.contentWindow && event.origin === origin &&
        event.data === 'exact-design:preview-shown') send('message', event.data);
  };
  function clear() {
    window.removeEventListener('message', message);
    frame?.remove();
    frame = null;
  }
  return {
    update({ previewUrl, frameTitle, onboarding }) {
      if (frame && current === previewUrl) {
        frame.title = frameTitle;
        return;
      }
      clear();
      const url = previewURL(previewUrl);
      if (!url) return;
      // Replacing the frame avoids adding its navigations to Studio history.
      const next = document.createElement('iframe');
      next.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-forms');
      next.style.cssText = 'display:block;width:100%;height:100%;border:0;outline:none;box-shadow:none';
      next.title = frameTitle;
      if (String(onboarding) === 'true') {
        next.onload = () => {
          if (next === frame && next.isConnected) send('load');
        };
        window.addEventListener('message', message);
      }
      frame = next;
      origin = url.origin;
      current = previewUrl;
      next.src = url.href;
      node.append(next);
    },
    destroy: clear,
  };
}
