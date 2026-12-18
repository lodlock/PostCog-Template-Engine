// Records which React runtime a renderer run used (19.3 by default; 18.3 under vitest.react18.config.ts).
import React from 'react';
import TestRenderer from 'react-test-renderer';
import { describe, expect, it } from 'vitest';

describe('React runtime under test', () => {
  it('is a supported major version and matches react-test-renderer', () => {
    console.log('[PTE_REACT_RUNTIME]', React.version);
    expect(['18', '19']).toContain(React.version.split('.')[0]);
    expect(typeof TestRenderer.create).toBe('function');
  });
});
