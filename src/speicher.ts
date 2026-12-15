// Writing to localStorage never throws: private mode, a full quota or a blocked storage just keep the old value.
// null removes the key.
export const schreiben = (k: string, v: string | null) => {
  try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {}
};
