/** Downloads fail now and then, above all on phones. Try a few times before giving up. */
export async function retry(job, tries = 4) {
  for (let i = 1; ; i++) {
    try { return await job(); } catch (e) { if (i >= tries) throw e; await new Promise((r) => setTimeout(r, 300 * 2 ** (i - 1))); }
  }
}

/** Fetch and read a file, retrying the whole download if it is refused or cut short. */
export const getFile = (url, as) => retry(async () => {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return r[as]();
});
