import { FieldBindingSpec, HiddenValuePolicy, PostCogUiDefinition } from '@postcog/schemas';
import { AppStateMap } from './conditions';
import { getOwn } from './safe-lookup';
import { ResolvedNode, ResolvedPresentationTree } from './presentation-resolver';

export interface FieldValidationError {
  nodeId: string;
  stateKey: string;
  message: string;
}

export interface ScreenValidationResult {
  valid: boolean;
  errors: FieldValidationError[];
}

function validateSingleField(
  node: ResolvedNode,
  field: FieldBindingSpec,
  state: AppStateMap,
  errors: FieldValidationError[]
): void {
  const policy: HiddenValuePolicy = field.hiddenValuePolicy ?? 'preserve-and-validate';
  const label = node.spec.props?.label ?? node.spec.accessibility?.label ?? field.stateKey;

  if (!node.visible) {
    // Required fields must never silently bypass validation when hidden unless explicitly omitted as non-required.
    if (field.required) {
      // Continue to check requirement even when hidden.
    } else if (policy !== 'preserve-and-validate') {
      return;
    }
  }

  const rawValue = getOwn(state, field.stateKey);
  const isEmpty =
    rawValue === undefined ||
    rawValue === null ||
    (typeof rawValue === 'string' && rawValue.trim().length === 0) ||
    (Array.isArray(rawValue) && rawValue.length === 0);

  if (field.required && isEmpty) {
    errors.push({
      nodeId: node.spec.id,
      stateKey: field.stateKey,
      message: `${label} is required.`,
    });
    return;
  }

  if (isEmpty) {
    return;
  }

  if (typeof rawValue === 'string') {
    if (field.minLength !== undefined && rawValue.trim().length < field.minLength) {
      errors.push({
        nodeId: node.spec.id,
        stateKey: field.stateKey,
        message: `${label} must be at least ${field.minLength} characters.`,
      });
    }
    if (field.maxLength !== undefined && rawValue.length > field.maxLength) {
      errors.push({
        nodeId: node.spec.id,
        stateKey: field.stateKey,
        message: `${label} must not exceed ${field.maxLength} characters.`,
      });
    }
    if (field.options && field.options.length > 0) {
      const allowed = new Set(field.options.map((o) => o.value));
      if (!allowed.has(rawValue)) {
        errors.push({
          nodeId: node.spec.id,
          stateKey: field.stateKey,
          message: `${label} has an unsupported option "${rawValue}".`,
        });
      }
    }
  }

  if (typeof rawValue === 'number') {
    if (!Number.isFinite(rawValue)) {
      errors.push({
        nodeId: node.spec.id,
        stateKey: field.stateKey,
        message: `${label} must be a finite number.`,
      });
      return;
    }
    if (field.min !== undefined && rawValue < field.min) {
      errors.push({
        nodeId: node.spec.id,
        stateKey: field.stateKey,
        message: `${label} must be at least ${field.min}.`,
      });
    }
    if (field.max !== undefined && rawValue > field.max) {
      errors.push({
        nodeId: node.spec.id,
        stateKey: field.stateKey,
        message: `${label} must not exceed ${field.max}.`,
      });
    }
  }
}

export function validateScreenFields(
  ui: PostCogUiDefinition,
  screenId: string,
  state: AppStateMap,
  resolvedTree: ResolvedPresentationTree
): ScreenValidationResult {
  const errors: FieldValidationError[] = [];
  const screen = resolvedTree.screens.find((s) => s.spec.id === screenId);
  if (!screen) {
    return { valid: true, errors };
  }

  const visit = (node: ResolvedNode): void => {
    if (node.spec.field) {
      validateSingleField(node, node.spec.field, state, errors);
    }
    for (const child of node.children) {
      visit(child);
    }
  };

  for (const child of screen.children) {
    visit(child);
  }

  void ui;
  return {
    valid: errors.length === 0,
    errors,
  };
}
