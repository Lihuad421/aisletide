import { batch, timing } from './experiments.js';
self.onmessage = ({ data: { input, base, trial, at, plan } }) => {
  try {
    self.postMessage({
      results: plan
        ? timing(input, base, trial, (n, total) => self.postMessage({ progress: n + ' / ' + total }))
        : batch(input, base, trial, at),
    });
  } catch (e) {
    self.postMessage({ error: e.message });
  }
};
