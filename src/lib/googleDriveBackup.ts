const CLIENT_ID = (import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined) || '274915243732-k1pbt6lraeg1iclffuvj4oqkq85g2hp4.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';

declare global { interface Window { google?: any } }

export const isGoogleDriveConfigured = () => Boolean(CLIENT_ID);

const loadGis = () => new Promise<void>((resolve, reject) => {
  if (window.google?.accounts?.oauth2) return resolve();
  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.onload = () => resolve();
  script.onerror = () => reject(new Error('Google sign-in could not load'));
  document.head.appendChild(script);
});

export const getDriveToken = async (): Promise<string> => {
  if (!CLIENT_ID) throw new Error('Google Drive backup is not configured yet');
  await loadGis();
  return new Promise((resolve, reject) => {
    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: CLIENT_ID,
      scope: SCOPE,
      callback: (response: any) => {
        if (response?.access_token) resolve(response.access_token);
        else reject(new Error(response?.error || 'Google permission was not given'));
      },
      error_callback: () => reject(new Error('Google permission was cancelled')),
    });
    client.requestAccessToken();
  });
};

/**
 * Which Google account this token belongs to. Returns the account
 * actually used for THIS backup/restore (null if it could not be
 * read) — callers must show this, not a stale label from an earlier
 * connection, so the restore preview never names the wrong Drive
 * account. The stored label is only the Settings "connected
 * account" hint and is owner-reconciled on sign-in/out.
 */
const rememberDriveAccount = async (token: string): Promise<string | null> => {
  try {
    const response = await fetch('https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName)', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.ok) {
      const data = await response.json();
      if (data.user?.emailAddress) {
        localStorage.setItem('xpenzy-drive-account', data.user.emailAddress);
        return data.user.emailAddress as string;
      }
    }
  } catch { /* account label is optional */ }
  return null;
};

export const uploadBackupToDrive = async (backup: unknown) => {
  const token = await getDriveToken();
  const driveAccount = await rememberDriveAccount(token);
  const name = `xpenzy-backup-${new Date().toISOString().split('T')[0]}.json`;
  const metadata = { name, mimeType: 'application/json' };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', new Blob([JSON.stringify(backup)], { type: 'application/json' }));
  const response = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,createdTime', {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  if (!response.ok) throw new Error(`Drive upload failed (${response.status})`);
  const file = await response.json();
  return { ...file, driveAccount };
};

export const downloadLatestBackupFromDrive = async () => {
  const token = await getDriveToken();
  const driveAccount = await rememberDriveAccount(token);
  const query = encodeURIComponent("name contains 'xpenzy-backup-' and trashed=false");
  const listResponse = await fetch(`https://www.googleapis.com/drive/v3/files?q=${query}&orderBy=createdTime desc&pageSize=1&fields=files(id,name,createdTime)`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!listResponse.ok) throw new Error(`Drive search failed (${listResponse.status})`);
  const list = await listResponse.json();
  const file = list.files?.[0];
  if (!file) throw new Error('No Xpenzy backup found in this Google Drive');
  const fileResponse = await fetch(`https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!fileResponse.ok) throw new Error(`Drive download failed (${fileResponse.status})`);
  return {
    backup: await fileResponse.json(),
    name: file.name as string,
    createdTime: (file.createdTime as string | undefined) || null,
    driveAccount,
  };
};
