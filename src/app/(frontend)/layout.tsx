import type { Metadata } from 'next'
import React from 'react'

export const metadata: Metadata = {
  title: 'Маяк Междумирья',
  description: 'Единая мультивселенная НРИ-клуба «Маяк»',
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body
        style={{
          margin: 0,
          fontFamily: 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif',
          background: '#0d1117',
          color: '#e6edf3',
        }}
      >
        {children}
      </body>
    </html>
  )
}
