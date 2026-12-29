import { useEffect, useState } from 'react';

export default function Loading() {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => setSlow(true), 4000);
    return () => clearTimeout(t);
  }, []);
  return <p role="status">{slow ? 'Waking the free server. This can take about a minute.' : 'Loading…'}</p>;
}
