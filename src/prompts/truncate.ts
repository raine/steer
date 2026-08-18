export interface TextWindow {
  before: string;
  after: string;
}

export function truncateAroundTarget(
  before: string,
  after: string,
  characterLimit: number,
): TextWindow {
  const limit = Math.max(0, Math.floor(characterLimit));
  if (limit === 0) return { before: '', after: '' };

  let beforeCount = Math.min(before.length, Math.ceil(limit / 2));
  let afterCount = Math.min(after.length, limit - beforeCount);
  let unused = limit - beforeCount - afterCount;

  const extraAfter = Math.min(unused, after.length - afterCount);
  afterCount += extraAfter;
  unused -= extraAfter;
  beforeCount += Math.min(unused, before.length - beforeCount);

  return {
    before: before.slice(-beforeCount),
    after: after.slice(0, afterCount),
  };
}
