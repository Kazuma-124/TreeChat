export const errMsg = (e: unknown) => e instanceof Error ? e.message : String(e);

export async function runAction(label: string, action: () => Promise<unknown>, refresh?: () => Promise<void>) {
  try {
    await action();
    await refresh?.();
  } catch (e) { alert(`${label}失败：${errMsg(e)}`); }
}
