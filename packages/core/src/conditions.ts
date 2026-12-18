import { CapabilityGrant, JsonPrimitive, VisibilityConditionSpec } from '@postcog/schemas';
import { getOwn } from './safe-lookup';

export type AppStateMap = Record<string, JsonPrimitive | JsonPrimitive[] | undefined>;

/**
 * Pure declarative condition evaluator. Zero eval, zero dynamic code execution.
 */
export function evaluateCondition(
  condition: VisibilityConditionSpec | undefined,
  state: AppStateMap,
  capabilities: Record<string, CapabilityGrant>
): boolean {
  if (!condition) {
    return true;
  }

  switch (condition.kind) {
    case 'equals':
      return getOwn(state, condition.stateKey) === condition.value;

    case 'notEquals':
      return getOwn(state, condition.stateKey) !== condition.value;

    case 'in': {
      const val = getOwn(state, condition.stateKey);
      if (Array.isArray(val) || val === undefined) {
        return false;
      }
      return condition.values.includes(val);
    }

    case 'truthy': {
      const val = getOwn(state, condition.stateKey);
      return Boolean(val) && (!Array.isArray(val) || val.length > 0);
    }

    case 'falsy': {
      const val = getOwn(state, condition.stateKey);
      return !val || (Array.isArray(val) && val.length === 0);
    }

    case 'capability': {
      const grant = getOwn(capabilities, condition.capability);
      if (!grant || !grant.supported) {
        return false;
      }
      if (condition.requireAuthorized !== false) {
        return grant.authorized;
      }
      return true;
    }

    case 'and':
      return condition.conditions.every((sub) => evaluateCondition(sub, state, capabilities));

    case 'or':
      return condition.conditions.some((sub) => evaluateCondition(sub, state, capabilities));

    case 'not':
      return !evaluateCondition(condition.condition, state, capabilities);
  }
}
