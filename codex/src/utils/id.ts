export function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(16).slice(2)}`;
}

export function generateId(): string {
  return `id_${Date.now()}_${Math.random().toString(36).substring(2, 11)}`;
}
