// react-test-renderer 19 logs a deprecation notice on every create(). It is the only
// reconciler-based harness that runs the RN shim under Vitest, so the notice is expected
// and filtered here to keep test output readable. Every other console.error is untouched.
const originalError = console.error;
console.error = (...args: unknown[]) => {
  if (typeof args[0] === 'string' && args[0].startsWith('react-test-renderer is deprecated')) {
    return;
  }
  originalError(...args);
};
