type ClassValue = string | number | bigint | boolean | null | undefined | ReactNodeLike;
type ReactNodeLike = object;

/** Join truthy class names. Non-string values are ignored. */
export function cx(...parts: ClassValue[]): string {
  return parts.filter((p): p is string => typeof p === 'string' && p.length > 0).join(' ');
}
