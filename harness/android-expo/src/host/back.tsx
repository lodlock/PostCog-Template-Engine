// Host-owned Android Back. App registers the only BackHandler listener; screens add handlers through
// BackContext and are asked first, newest first. That order does not depend on effect timing
// (S1 finding H-3). PTE registers no Back handling of its own.
import React from 'react';

/** Returns true when it handled Back. */
export type BackInterceptor = () => boolean;

export interface BackDispatcher {
  register: (interceptor: BackInterceptor) => () => void;
  /** Asks the interceptors, newest first; true when one handled Back. */
  dispatch: () => boolean;
}

export function createBackDispatcher(): BackDispatcher {
  const stack: BackInterceptor[] = [];
  return {
    register(interceptor) {
      stack.push(interceptor);
      return () => {
        const index = stack.lastIndexOf(interceptor);
        if (index >= 0) stack.splice(index, 1);
      };
    },
    dispatch() {
      return [...stack].reverse().some((interceptor) => interceptor());
    },
  };
}

export const BackContext = React.createContext<BackDispatcher | null>(null);

/** Registers a screen's Back handler while it is mounted; the latest closure is always used. */
export function useScreenBack(handler: BackInterceptor): void {
  const dispatcher = React.useContext(BackContext);
  const latest = React.useRef(handler);
  latest.current = handler;
  React.useEffect(() => dispatcher?.register(() => latest.current()), [dispatcher]);
}
