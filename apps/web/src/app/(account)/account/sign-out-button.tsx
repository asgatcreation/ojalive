'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '../../../components/ui';
import { signOutAction } from '../actions';

/**
 * Signing out goes through a server action rather than the client, so the
 * cookie is cleared by the same origin that set it and the next render has
 * already forgotten who you were.
 */
export function SignOutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);

  return (
    <Button
      variant="secondary"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void signOutAction().then(() => {
          router.push('/');
          router.refresh();
        });
      }}
    >
      {busy ? 'Signing out…' : 'Sign out'}
    </Button>
  );
}
