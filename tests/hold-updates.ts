/** Delays Lit updates so a test controls what happens between an input change and reconciliation. */
export function holdUpdates(element: HTMLElement): () => void {
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const host = element as unknown as { scheduleUpdate(): unknown };
  const scheduleUpdate = host.scheduleUpdate.bind(element);
  host.scheduleUpdate = async () => {
    await held;
    return scheduleUpdate();
  };
  return release;
}
