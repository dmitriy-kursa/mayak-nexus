import type { Metadata } from 'next'
import './tokens.css'
import {Shell} from './Shell'
import {session} from './session'
import React from 'react'

export const metadata: Metadata = {
  title: 'Маяк Междумирья',
  description: 'Единая мультивселенная НРИ-клуба «Маяк»',
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const {user}=await session()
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
        <Shell viewer={user?{name:user.displayName, role:user.role}:null}>{children}</Shell>
      </body>
    </html>
  )
}

export const dynamic = "force-dynamic";
