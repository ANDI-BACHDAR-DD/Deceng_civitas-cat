type SnapCallbacks = { onSuccess?: () => void; onPending?: () => void; onError?: () => void; onClose?: () => void };
declare global {
  interface Window { snap?: { pay: (token: string, callbacks: SnapCallbacks) => void } }
}

/** Loads Midtrans' Snap script once, with the public client key it expects on the tag. */
export function loadSnap(scriptUrl: string, clientKey: string): Promise<NonNullable<Window["snap"]>> {
  if (window.snap) return Promise.resolve(window.snap);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = scriptUrl;
    script.dataset.clientKey = clientKey;
    script.onload = () => (window.snap ? resolve(window.snap) : reject(new Error("Snap did not start")));
    script.onerror = () => {
      script.remove();
      reject(new Error("Snap could not be loaded"));
    };
    document.head.append(script);
  });
}
