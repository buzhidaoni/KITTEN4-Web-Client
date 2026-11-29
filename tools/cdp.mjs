const PORT = process.env.CDP_PORT || 9333;

async function targets() {
  const r = await fetch(`http://127.0.0.1:${PORT}/json/list`);
  return r.json();
}

async function connect() {
  const list = await targets();
  const page = list.find(t => t.type === 'page');
  if (!page) throw new Error('no page target');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { res, rej } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) rej(new Error(JSON.stringify(msg.error)));
      else res(msg.result);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const _id = ++id;
    pending.set(_id, { res, rej });
    ws.send(JSON.stringify({ id: _id, method, params }));
  });
  try {
    await send('Network.enable');
    await send('Network.setCacheDisabled', { cacheDisabled: true });
  } catch (e) {}
  return { send, ws, page };
}

const [cmd, arg, arg2] = process.argv.slice(2);
const c = await connect();

if (cmd === 'eval') {
  const r = await c.send('Runtime.evaluate', {
    expression: arg,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true,
  });
  if (r.exceptionDetails) {
    console.log('EXCEPTION:', r.exceptionDetails.exception?.description || JSON.stringify(r.exceptionDetails));
  } else {
    console.log(typeof r.result.value === 'string' ? r.result.value : JSON.stringify(r.result.value, null, 1));
  }
} else if (cmd === 'shot') {
  const r = await c.send('Page.captureScreenshot', { format: 'png' });
  const fs = await import('fs');
  fs.writeFileSync(arg, Buffer.from(r.data, 'base64'));
  console.log('saved', arg);
} else if (cmd === 'goto') {
  await c.send('Page.enable');
  await c.send('Page.navigate', { url: arg });
  console.log('navigated', arg);
} else if (cmd === 'loadshot') {

  const [href, delay, out] = [arg, parseInt(arg2) || 500, process.argv.slice(2)[3] || '/tmp/load.png'];
  await c.send('Page.enable');
  await c.send('Runtime.enable');
  await c.send('Page.navigate', { url: href });
  await new Promise(r => setTimeout(r, delay));
  const r = await c.send('Page.captureScreenshot', { format: 'png' });
  const fs = await import('fs');
  fs.writeFileSync(out, Buffer.from(r.data, 'base64'));
  console.log('saved', out, 'at', delay + 'ms');
} else if (cmd === 'type') {

  await c.send('Input.insertText', { text: arg });
  console.log('typed', arg);
} else if (cmd === 'click') {
  const [x, y] = [+arg, +arg2];
  await c.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
  await c.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  console.log('click', x, y);
} else if (cmd === 'mouse') {
  const [type, x, y] = [arg, +arg2, +process.argv[5]];
  await c.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
  console.log('mouse', type, x, y);
} else if (cmd === 'viewport') {
  const [w, h] = [parseInt(arg), parseInt(arg2)];
  await c.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: false });
  console.log('viewport', w, h);
} else if (cmd === 'shot_full') {
  const r = await c.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
  const fs = await import('fs');
  fs.writeFileSync(arg, Buffer.from(r.data, 'base64'));
  console.log('saved', arg);
} else if (cmd === 'addscript') {

  await c.send('Page.enable');
  await c.send('Page.addScriptToEvaluateOnNewDocument', { source: arg });
  console.log('script added');
} else if (cmd === 'upload') {

  const [selector, filePath] = [arg, arg2];
  await c.send('DOM.enable');
  const { root } = await c.send('DOM.getDocument', { depth: -1 });
  const { nodeId } = await c.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  if (!nodeId) throw new Error('file input not found: ' + selector);
  await c.send('DOM.setFileInputFiles', { nodeId, files: [filePath] });
  console.log('uploaded', filePath);
} else if (cmd === 'key') {
  await c.send('Input.dispatchKeyEvent', { type: 'keyDown', key: arg, text: arg2 || '' });
  await c.send('Input.dispatchKeyEvent', { type: 'keyUp', key: arg });
  console.log('key', arg);
}
c.ws.close();
process.exit(0);
