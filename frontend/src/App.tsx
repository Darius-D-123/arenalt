import { useEffect, useState } from 'react';

type Health = { status: string; services: Record<string, boolean> };

export default function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then(setHealth)
      .catch(() => setError('API nepasiekiamas'));
  }, []);

  return (
    <main style={{ fontFamily: 'system-ui', padding: 32 }}>
      <h1>ArenaLT</h1>
      <p>E-sporto turnyrų platforma. Sistemos būsena:</p>
      {error && <p style={{ color: 'crimson' }}>{error}</p>}
      {health && (
        <ul>
          {Object.entries(health.services).map(([name, ok]) => (
            <li key={name}>
              {name}: {ok ? '✅ veikia' : '❌ nepasiekiama'}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
