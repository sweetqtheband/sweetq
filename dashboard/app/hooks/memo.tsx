// Custom hook for deep comparison memoization - prevents re-renders from server component props
import { useMemo, useState } from "react";

export function useDeepMemo<T>(value: T): T {
  const currentStringified = useMemo(() => JSON.stringify(value), [value]);
  const [memo, setMemo] = useState(() => ({ value, serialized: currentStringified }));

  if (memo.serialized !== currentStringified) {
    setMemo({ value, serialized: currentStringified });
    return value;
  }

  return memo.value;
}
