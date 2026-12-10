import config from '@payload-config'
import { getPayload } from 'payload'

export const dynamic = 'force-dynamic'

export default async function HomePage() {
  const payload = await getPayload({ config })

  const worlds = await payload.find({
    collection: 'worlds',
    limit: 50,
    sort: 'name',
  })

  return (
    <main style={{ maxWidth: 900, margin: '0 auto', padding: '64px 24px' }}>
      <h1 style={{ fontSize: 40, marginBottom: 8 }}>Маяк Междумирья</h1>
      <p style={{ opacity: 0.7, marginBottom: 48 }}>
        Единая мультивселенная. Каркас запущен.
      </p>

      <h2 style={{ fontSize: 20, marginBottom: 16 }}>
        Миры ({worlds.docs.length})
      </h2>

      {worlds.docs.length === 0 ? (
        <p style={{ opacity: 0.6 }}>
          Пока пусто. Зайди в <a href="/admin" style={{ color: '#58a6ff' }}>/admin</a>,
          создай аккаунт и добавь первый мир.
        </p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0 }}>
          {worlds.docs.map((w: any) => (
            <li
              key={w.id}
              style={{
                padding: '16px 20px',
                marginBottom: 12,
                border: '1px solid #30363d',
                borderRadius: 10,
                background: '#161b22',
              }}
            >
              <strong>{w.name}</strong>
              {w.summary ? (
                <div style={{ opacity: 0.7, marginTop: 6, fontSize: 14 }}>{w.summary}</div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
