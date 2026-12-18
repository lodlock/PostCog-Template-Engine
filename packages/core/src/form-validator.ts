import { PostCogUiDefinition } from '@postcog/schemas';
import { AppStateMap } from './conditions';
import { checkInputValue, InputProblemCode } from './inputs';
import { HiddenCategory, ResolvedNode, ResolvedPresentationTree } from './presentation-resolver';
import { getOwn } from './safe-lookup';

/**
 * How to make a hidden or collapsed field reachable so the user can correct it.
 * Pass `revealNodeIds` to resolvePresentationTree (or let the renderer do it) to show the
 * field and expand its containers. User customization never makes a correction impossible.
 */
export interface FieldRecovery {
  screenId: string;
  nodeId: string;
  /** Nodes to force visible/expanded, outermost first. */
  revealNodeIds: string[];
  hiddenCategory?: Exclude<HiddenCategory, 'irrelevant'>;
}

export interface FieldValidationError {
  nodeId: string;
  stateKey: string;
  /** Human-readable message. Never contains the submitted value. */
  message: string;
  code?: InputProblemCode;
  /** Present when the field is hidden or inside a collapsed container. */
  recovery?: FieldRecovery;
}

export interface ScreenValidationResult {
  valid: boolean;
  errors: FieldValidationError[];
}

interface ScreenBinding {
  node: ResolvedNode;
  revealPath: string[];
}

function collectScreenBindings(children: ResolvedNode[]): Map<string, ScreenBinding[]> {
  const out = new Map<string, ScreenBinding[]>();
  const visit = (node: ResolvedNode, path: string[]): void => {
    const needsReveal = (!node.visible && node.relevant) || node.collapsed;
    const key = node.spec.field?.stateKey;
    if (key) {
      const list = out.get(key) ?? [];
      list.push({ node, revealPath: !node.visible && node.relevant ? [...path, node.spec.id] : path });
      out.set(key, list);
    }
    const childPath = needsReveal ? [...path, node.spec.id] : path;
    for (const child of node.children) visit(child, childPath);
  };
  for (const child of children) visit(child, []);
  return out;
}

/**
 * Validates exactly the values a submission from `resolvedTree` would carry
 * (`effectiveSubmissionState`) for the state keys bound on `screenId` (ADR 0007, 0008):
 *
 * - values excluded from submission (irrelevant, omitted, dropped, degraded) are not validated
 *   and are never required;
 * - submitted values are type-checked and checked against their effective input definition;
 * - errors on hidden or collapsed fields carry a recovery path.
 *
 * `state` is accepted for signature compatibility; the tree's snapshot is authoritative.
 */
export function validateScreenFields(
  ui: PostCogUiDefinition,
  screenId: string,
  state: AppStateMap,
  resolvedTree: ResolvedPresentationTree
): ScreenValidationResult {
  void ui;
  void state;
  const errors: FieldValidationError[] = [];
  const screen = resolvedTree.screens.find((s) => s.spec.id === screenId);
  if (!screen) {
    return { valid: true, errors };
  }

  const bindings = collectScreenBindings(screen.children);
  for (const [key, list] of bindings) {
    const info = getOwn(resolvedTree.submission, key);
    const def = getOwn(resolvedTree.inputDefinitions, key);
    if (!info || !def || info.status === 'excluded') continue;

    const usable = list.filter((b) => b.node.relevant && !b.node.degraded);
    const target = usable.find((b) => b.node.visible) ?? usable[0] ?? list[0];
    const node = target.node;
    const label =
      node.text.label ??
      resolvedTree.translator.t(def.labelKey, def.label, undefined, `$.inputs.${key}.label`) ??
      node.text.accessibilityLabel ??
      key;
    const value = getOwn(resolvedTree.effectiveSubmissionState, key);
    const problems = checkInputValue(def, value, label, { optionSources: resolvedTree.optionSources });
    if (problems.length === 0) continue;

    const recovery: FieldRecovery | undefined =
      target.revealPath.length > 0
        ? {
            screenId,
            nodeId: node.spec.id,
            revealNodeIds: [...target.revealPath],
            hiddenCategory: info.hiddenCategory,
          }
        : undefined;

    for (const problem of problems) {
      errors.push({
        nodeId: node.spec.id,
        stateKey: key,
        // Hosts localize through `pte.validation.<code>` with {label} and the violated bound.
        message: resolvedTree.translator.t(`pte.validation.${problem.code}`, problem.message, problem.params) ?? problem.message,
        code: problem.code,
        ...(recovery ? { recovery } : {}),
      });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}
