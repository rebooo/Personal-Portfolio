const waiting: (() => void)[] = [];
const { port1, port2 } = new MessageChannel();
port1.onmessage = () => waiting.shift()?.();

/**
 * Ends the current task, so the browser can paint and answer input before the work goes on. A message rather than
 * `scheduler.yield`: that one jumps the queue, and React has to mount the page while the world is being built.
 */
export const breathe = () => new Promise<void>((resolve) => {
  waiting.push(resolve);
  port2.postMessage(null);
});
