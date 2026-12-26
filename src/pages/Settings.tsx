import { useState, useEffect, useRef } from 'react';
import { formatDisplayDate } from '@/lib/dateFormat';
import { 
  User, 
  Moon, 
  Sun, 
  Bell, 
  Download, Upload, 
  Languages, 
  Trash2, 
  Shield,
  LockKeyhole,
  Edit,
  FileText,
  Sparkles,
  Check,
  RefreshCw,
  Loader2,
  ImagePlus,
  Camera,
  Play,
  Star,
} from 'lucide-react';
import { REPLAY_TOUR_EVENT } from '@/lib/newUserTour';
import { getOnline, isNetworkError, probeConnectivity, useOnline } from '@/lib/connectivity';
import { loadCachedSettings, saveCachedSettings, withSettingsTimeout } from '@/lib/settingsCache';
import { enqueueOp, pendingCount } from '@/lib/offlineQueue';
import { formatBackupCounts, getBackupCounts, missingBackupSections, totalBackupCount } from '@/lib/backupIntegrity';
import { useAuth } from '@/contexts/AuthContext';
import { supabase } from '@/integrations/supabase/client';
import { UserMenu } from '@/components/ui/user-menu';
import { FinanceLogo } from '@/components/ui/finance-logo';
import { PrivacySettings } from '@/components/ui/privacy-settings';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Separator } from '@/components/ui/separator';
import { FormDialog } from '@/components/ui/form-dialog';
import { LegalDialog, type LegalPageType } from '@/components/ui/legal-dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { database } from '@/lib/database';
import { useToast } from '@/hooks/use-toast';
import type { useAppUpdate } from '@/hooks/useAppUpdate';
import { CURRENT_WHATS_NEW } from '@/lib/whatsNew';
import { OPEN_APP_UPDATES_EVENT, consumeAppUpdatesFocus } from '@/lib/appUpdateNotification';
import { Security } from './Security';
import { EmailAutoAdd } from '@/components/settings/EmailAutoAdd';
import { CARD_COLORS, CARD_PAGE_LABELS, cardStyleFromConfig, getCardConfig, resetCardConfig, setCardConfig, type CardPage } from '@/lib/cardColors';
import { isGoogleDriveConfigured, uploadBackupToDrive, downloadLatestBackupFromDrive } from '@/lib/googleDriveBackup';
import { driveBackupReminderState, normalizeDrivePeriod } from '@/lib/driveBackupReminder';
import { AccountManagement } from '@/components/settings/AccountManagement';
import { DeleteAccountDialog } from '@/components/settings/DeleteAccountDialog';
import { NotificationSettings } from '@/components/settings/NotificationSettings';
import { ReviewXpenzy } from '@/components/reviews/ReviewXpenzy';
import { useFinancial } from '@/contexts/FinancialContext';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { usePrivacy } from '@/contexts/PrivacyContext';
import { maskEmail, maskName } from '@/lib/security';
import { useTheme } from 'next-themes';
import { useLanguage, languageOptions } from '@/i18n/language';
import { readLoadDiagnostic } from '@/lib/loadDiagnostics';

// India-only app: "today" is the IST calendar day, never the UTC day
// (UTC flips at 5:30am IST, so early-morning entries got yesterday's date).
const istToday = () => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date());
  const part = (type: string) => parts.find(item => item.type === type)?.value ?? '';
  return `${part('year')}-${part('month')}-${part('day')}`;
};

// On touch devices the keyboard covers the lower half of the dialog;
// keep the focused field visible inside the scrollable body.
const scrollFocusedFieldIntoView = (event: React.FocusEvent) => {
  const target = event.target as HTMLElement;
  if (!target.matches('input, textarea, select')) return;
  if (!window.matchMedia?.('(pointer: coarse)').matches) return;
  window.setTimeout(() => target.scrollIntoView({ block: 'center', behavior: 'smooth' }), 300);
};
interface SettingsProps {
  appUpdate: ReturnType<typeof useAppUpdate>;
  onNavigate?: (screen: string) => void;
}

export const Settings = ({ appUpdate, onNavigate }: SettingsProps) => {
  const { user } = useAuth();
  const { preferences } = usePrivacy();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const { t, language, setLanguage } = useLanguage();
  const { resetFinancialData, data: financialData } = useFinancial();
  const online = useOnline();
  const [accountsOpen, setAccountsOpen] = useState(() => {
    // New-user tour step 2 highlights Add Account inside this section.
    try {
      if (sessionStorage.getItem('xpenzy:tour-open-accounts') === '1') {
        sessionStorage.removeItem('xpenzy:tour-open-accounts');
        return true;
      }
    } catch { /* ignore */ }
    return false;
  });
  useEffect(() => {
    const openAccounts = () => setAccountsOpen(true);
    window.addEventListener('xpenzy:tour-open-accounts', openAccounts);
    return () => window.removeEventListener('xpenzy:tour-open-accounts', openAccounts);
  }, []);
  // App-update notification tap / deep link
  // (/app?screen=settings&section=app-updates): land on the App
  // updates card, not the top of Settings. Retries cover the page
  // still settling (screen-change scroll-to-top runs first).
  useEffect(() => {
    let timers: number[] = [];
    const scrollToAppUpdates = () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers = [350, 900].map((delay) => window.setTimeout(() => {
        document.getElementById('app-updates')
          ?.scrollIntoView({ block: 'start', behavior: 'smooth' });
      }, delay));
    };
    if (consumeAppUpdatesFocus()) scrollToAppUpdates();
    const onOpenAppUpdates = () => {
      consumeAppUpdatesFocus();
      scrollToAppUpdates();
    };
    window.addEventListener(OPEN_APP_UPDATES_EVENT, onOpenAppUpdates);
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener(OPEN_APP_UPDATES_EVENT, onOpenAppUpdates);
    };
  }, []);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [languageOpen, setLanguageOpen] = useState(false);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [dataOpen, setDataOpen] = useState(false);
  const [colorsOpen, setColorsOpen] = useState(false);
  const [, setColorTick] = useState(0);
  const [cardDrafts, setCardDrafts] = useState<Record<string, ReturnType<typeof getCardConfig>>>({});
  const [drivePeriod, setDrivePeriod] = useState(() => normalizeDrivePeriod(localStorage.getItem('xpenzy-drive-backup-period')));
  const [lastDriveBackup, setLastDriveBackup] = useState(() => localStorage.getItem('xpenzy-last-drive-backup'));
  const [driveAccount, setDriveAccount] = useState(() => localStorage.getItem('xpenzy-drive-account'));
  const [restorePreview, setRestorePreview] = useState<any>(null);
  const [restoreSource, setRestoreSource] = useState<{ kind: string; fileName?: string; fileDate?: string | null; driveAccount?: string | null } | null>(null);
  const [restoreResult, setRestoreResult] = useState<any>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  // Backup requested while phone-only changes are still unsynced: warn
  // first, let the user cancel or knowingly continue without them.
  const [pendingExportWarning, setPendingExportWarning] = useState<{ action: 'download' | 'drive'; count: number } | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const userId = user?.id;
  const { toast } = useToast();
  
  // Notification settings live in ONE surface: the Notifications
  // card below (NotificationSettings). A second push_notifications
  // state/handler used to sit here, loaded and cached but never
  // shown or honoured by the push sender — removed in Batch 4.
  const [aiMemoryEnabled, setAiMemoryEnabled] = useState(() => loadCachedSettings(user?.id).aiMemoryEnabled ?? true);
  const [aiMemories, setAiMemories] = useState<Array<{ id: string; memory: string }>>(() => loadCachedSettings(user?.id).aiMemories ?? []);
  const [cachedDisplayName, setCachedDisplayName] = useState(() => loadCachedSettings(user?.id).displayName || '');
  const [isUpdatingAIMemory, setIsUpdatingAIMemory] = useState(false);
  // Settings must never block on the network: cached/local values render
  // immediately and server values only refresh them in the background.
  const [isLoading, setIsLoading] = useState(false);
  
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [cropSrc, setCropSrc] = useState<string | null>(null);
  const [cropZoom, setCropZoom] = useState(1);
  const [cropX, setCropX] = useState(50);
  const [cropY, setCropY] = useState(50);
  const [showChangePassword, setShowChangePassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordFieldError, setPasswordFieldError] = useState<{ fieldId: string; message: string } | null>(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const [profileInitialName, setProfileInitialName] = useState('');
  const profileLockRef = useRef(false);
  const [showResetDialog, setShowResetDialog] = useState(false);
  const [showDeleteAccountDialog, setShowDeleteAccountDialog] = useState(false);
  const [legalDialog, setLegalDialog] = useState<LegalPageType | null>(null);
  const [isResettingData, setIsResettingData] = useState(false);
  const [resetPassword, setResetPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const cropCanvasRef = useRef<HTMLCanvasElement>(null);
  const cropDragRef = useRef<{ x: number; y: number; cropX: number; cropY: number } | null>(null);
  useEffect(() => {
    if (!cropSrc || !cropCanvasRef.current) return;
    const img = new Image();
    img.onload = () => {
      const canvas = cropCanvasRef.current; if (!canvas) return;
      const ctx = canvas.getContext('2d'); if (!ctx) return;
      const side = Math.min(img.naturalWidth, img.naturalHeight) / cropZoom;
      const sx = (cropX / 100) * Math.max(0, img.naturalWidth - side);
      const sy = (cropY / 100) * Math.max(0, img.naturalHeight - side);
      ctx.clearRect(0, 0, 448, 448);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, 448, 448);
    };
    img.src = cropSrc;
  }, [cropSrc, cropZoom, cropX, cropY]);
  const { status: updateStatus, history, historyError, whatsNew, lastCheckedAt, checkForUpdates, applyUpdate } = appUpdate;

  // Load user preferences: cache first (fully usable offline), then a
  // verified-connectivity background refresh. A network failure offline
  // is expected and must not toast "could not be fully loaded".
  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    const cached = loadCachedSettings(userId);
    if (cached.aiMemoryEnabled !== undefined) setAiMemoryEnabled(cached.aiMemoryEnabled);
    if (cached.aiMemories) setAiMemories(cached.aiMemories);
    if (cached.displayName) setCachedDisplayName(cached.displayName);

    const refresh = async () => {
      // getOnline() can be stale-true when the network just dropped;
      // verify before touching Supabase so offline opens stay silent.
      if (!(await probeConnectivity(true)) || cancelled) return;
      const [prefsResult, memoriesResult] = await Promise.allSettled([
        withSettingsTimeout(database.userPreferences.get()),
        withSettingsTimeout((async () => {
          const { data, error } = await supabase
            .from('ai_user_memories')
            .select('id, memory')
            .eq('user_id', userId)
            .order('created_at', { ascending: false });
          if (error) throw error;
          return data || [];
        })()),
      ]);
      if (cancelled) return;
      if (prefsResult.status === 'fulfilled' && prefsResult.value) {
        const prefs = prefsResult.value;
        if (!localStorage.getItem('vite-ui-theme')) setTheme(prefs.theme === 'dark' ? 'dark' : 'light');
        setAiMemoryEnabled(prefs.ai_memory_enabled ?? true);
        saveCachedSettings(userId, {
          aiMemoryEnabled: prefs.ai_memory_enabled ?? true,
        });
      } else if (prefsResult.status === 'rejected' && !isNetworkError(prefsResult.reason)) {
        console.error('Error loading preferences:', prefsResult.reason);
      }
      if (memoriesResult.status === 'fulfilled') {
        setAiMemories(memoriesResult.value);
        saveCachedSettings(userId, { aiMemories: memoriesResult.value });
      } else if (!isNetworkError(memoriesResult.reason)) {
        console.error('Error loading AI memories:', memoriesResult.reason);
      }
      setIsLoading(false);
    };
    void refresh();
    return () => { cancelled = true; };
    // Re-run when connectivity returns so cached values refresh themselves.
  }, [setTheme, userId, online]);

  const needsInternet = async (what: string) => {
    if (await probeConnectivity(true)) return false;
    toast({ title: 'Needs internet', description: `${what} needs internet. Connect and try again. Nothing was changed.`, variant: 'destructive' });
    return true;
  };

  const updatePreference = async (key: string, value: any) => {
    if (key === 'ai_memory_enabled') saveCachedSettings(userId, { aiMemoryEnabled: value });
    if (!getOnline()) {
      enqueueOp({ entity: 'preference', action: 'rpc', payload: { [key]: value } });
      toast({ title: 'Saved offline', description: 'Setting saved on this device. It will sync when internet returns.' });
      return;
    }
    try {
      await database.userPreferences.upsert({ [key]: value });
    } catch (error) {
      if (isNetworkError(error)) {
        enqueueOp({ entity: 'preference', action: 'rpc', payload: { [key]: value } });
        toast({ title: 'Saved offline', description: 'Setting saved on this device. It will sync when internet returns.' });
        return;
      }
      console.error('Error updating preference:', error);
      toast({
        title: "Error",
        description: "Failed to update preference",
        variant: "destructive",
      });
    }
  };

  const toggleTheme = async (checked: boolean) => {
    const newTheme = checked ? 'dark' : 'light';
    setTheme(newTheme);
    await updatePreference('theme', newTheme);
  };

  const handleAIMemoryChange = async (value: boolean) => {
    setIsUpdatingAIMemory(true);
    try {
      if (!getOnline()) {
        enqueueOp({ entity: 'preference', action: 'rpc', payload: { ai_memory_enabled: value } });
        setAiMemoryEnabled(value);
        saveCachedSettings(userId, { aiMemoryEnabled: value });
        toast({ title: 'Saved offline', description: 'AI memory setting will sync when internet returns.' });
        return;
      }
      await database.userPreferences.upsert({ ai_memory_enabled: value });
      setAiMemoryEnabled(value);
      saveCachedSettings(userId, { aiMemoryEnabled: value });
      toast({
        title: value ? 'AI memory enabled' : 'AI memory disabled',
        description: value
          ? 'Xpenzy AI can remember stable, non-sensitive preferences.'
          : 'Xpenzy AI will stop saving and using personal memories.',
      });
    } catch (error) {
      if (isNetworkError(error)) {
        enqueueOp({ entity: 'preference', action: 'rpc', payload: { ai_memory_enabled: value } });
        setAiMemoryEnabled(value);
        saveCachedSettings(userId, { aiMemoryEnabled: value });
        toast({ title: 'Saved offline', description: 'AI memory setting will sync when internet returns.' });
        return;
      }
      console.error('Error updating AI memory preference:', error);
      toast({
        title: 'Could not update AI memory setting',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsUpdatingAIMemory(false);
    }
  };

  const handleClearAIMemories = async () => {
    if (!user?.id || aiMemories.length === 0) return;
    if (!window.confirm('Delete all saved AI memories? This will not delete your chat history or financial records.')) return;

    if (!getOnline()) {
      enqueueOp({ entity: 'preference', action: 'rpc', payload: {}, meta: { kind: 'clearAiMemories' } });
      setAiMemories([]);
      saveCachedSettings(userId, { aiMemories: [] });
      toast({ title: 'Saved offline', description: 'AI memories will be deleted when internet returns.' });
      return;
    }
    setIsUpdatingAIMemory(true);
    const { error } = await supabase.from('ai_user_memories').delete().eq('user_id', user.id);
    setIsUpdatingAIMemory(false);
    if (error && isNetworkError(error)) {
      enqueueOp({ entity: 'preference', action: 'rpc', payload: {}, meta: { kind: 'clearAiMemories' } });
      setAiMemories([]);
      saveCachedSettings(userId, { aiMemories: [] });
      toast({ title: 'Saved offline', description: 'AI memories will be deleted when internet returns.' });
    } else if (error) {
      toast({
        title: 'Could not delete AI memories',
        description: error.message,
        variant: 'destructive',
      });
    } else {
      setAiMemories([]);
      saveCachedSettings(userId, { aiMemories: [] });
      toast({ title: 'AI memories deleted' });
    }
  };

  const handleEditProfile = async () => {
    if (profileLockRef.current) return;
    profileLockRef.current = true;
    setIsSavingProfile(true);
    try {
      await saveProfile();
    } finally {
      profileLockRef.current = false;
      setIsSavingProfile(false);
    }
  };

  const saveProfile = async () => {
    if (!getOnline()) {
      enqueueOp({ entity: 'profile', action: 'rpc', payload: { displayName } });
      setCachedDisplayName(displayName);
      saveCachedSettings(userId, { displayName });
      setShowEditProfile(false);
      toast({ title: 'Saved offline', description: 'Name saved on this device. It will sync when internet returns.' });
      return;
    }
    try {
      await database.profile.update(displayName);
      setCachedDisplayName(displayName);
      saveCachedSettings(userId, { displayName });
      setShowEditProfile(false);
      toast({
        title: "Success",
        description: "Profile updated successfully",
      });
    } catch (error) {
      if (isNetworkError(error)) {
        enqueueOp({ entity: 'profile', action: 'rpc', payload: { displayName } });
        setCachedDisplayName(displayName);
        saveCachedSettings(userId, { displayName });
        setShowEditProfile(false);
        toast({ title: 'Saved offline', description: 'Name saved on this device. It will sync when internet returns.' });
        return;
      }
      console.error('Error updating profile:', error);
      toast({
        title: "Error",
        description: "Failed to update profile",
        variant: "destructive",
      });
    }
  };


  const confirmCropAndUpload = async () => {
    if (!cropSrc || !user?.id) return;
    if (await needsInternet('Profile photo upload')) return;
    setIsUploadingAvatar(true);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => { img.onload = () => resolve(); img.onerror = () => reject(new Error('Could not read image')); img.src = cropSrc; });
      const side = Math.min(img.naturalWidth, img.naturalHeight) / cropZoom;
      const sx = (cropX / 100) * Math.max(0, img.naturalWidth - side);
      const sy = (cropY / 100) * Math.max(0, img.naturalHeight - side);
      const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 512;
      const ctx = canvas.getContext('2d'); if (!ctx) throw new Error('Crop failed');
      ctx.drawImage(img, sx, sy, side, side, 0, 0, 512, 512);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
      if (!blob) throw new Error('Crop failed');
      const avatarPath = `${user.id}/${crypto.randomUUID()}.jpg`;
      const storage = supabase.storage.from('avatars');
      const { error: uploadError } = await storage.upload(avatarPath, blob, { cacheControl: '3600', contentType: 'image/jpeg', upsert: false });
      if (uploadError) throw uploadError;
      const avatarUrl = storage.getPublicUrl(avatarPath).data.publicUrl;
      const { error: updateError } = await supabase.auth.updateUser({ data: { avatar_url: avatarUrl, avatar_path: avatarPath } });
      if (updateError) { await storage.remove([avatarPath]); throw updateError; }
      const previousAvatarPath = user.user_metadata?.avatar_path;
      if (typeof previousAvatarPath === 'string' && previousAvatarPath.startsWith(`${user.id}/`) && previousAvatarPath !== avatarPath) {
        await storage.remove([previousAvatarPath]);
      }
      URL.revokeObjectURL(cropSrc); setCropSrc(null);
      toast({ title: 'Profile photo updated' });
    } catch (error) {
      toast({ title: 'Could not update profile photo', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
    } finally { setIsUploadingAvatar(false); }
  };

  const handleAvatarUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowedTypes.includes(file.type)) {
      toast({
        title: 'Unsupported image format',
        description: 'Choose a JPEG, PNG, or WebP image.',
        variant: 'destructive',
      });
      input.value = '';
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      toast({
        title: 'Image is too large',
        description: 'Choose an image smaller than 10 MB.',
        variant: 'destructive',
      });
      input.value = '';
      return;
    }

    setCropSrc(URL.createObjectURL(file));
    setCropZoom(1); setCropX(50); setCropY(50);
    input.value = '';
    return;
    if (!user?.id) {
      toast({
        title: 'Could not upload profile photo',
        description: 'Sign in again and try once more.',
        variant: 'destructive',
      });
      input.value = '';
      return;
    }

    setIsUploadingAvatar(true);
    try {
      const extension = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      const avatarPath = `${user.id}/${crypto.randomUUID()}.${extension}`;
      const storage = supabase.storage.from('avatars');
      const { error: uploadError } = await storage.upload(avatarPath, file, {
        cacheControl: '3600',
        contentType: file.type,
        upsert: false,
      });
      if (uploadError) throw uploadError;

      const avatarUrl = storage.getPublicUrl(avatarPath).data.publicUrl;
      const { error: updateError } = await supabase.auth.updateUser({
        data: { avatar_url: avatarUrl, avatar_path: avatarPath },
      });
      if (updateError) {
        const { error: cleanupError } = await storage.remove([avatarPath]);
        if (cleanupError) console.error('Could not remove unlinked profile photo:', cleanupError);
        throw updateError;
      }

      const previousAvatarPath = user.user_metadata?.avatar_path;
      if (typeof previousAvatarPath === 'string'
        && previousAvatarPath.startsWith(`${user.id}/`)
        && previousAvatarPath !== avatarPath) {
        const { error: cleanupError } = await storage.remove([previousAvatarPath]);
        if (cleanupError) {
          toast({
            title: 'Profile photo updated',
            description: 'The previous photo could not be removed from storage.',
            variant: 'destructive',
          });
          return;
        }
      }

      toast({ title: 'Profile photo updated' });
    } catch (error) {
      console.error('Error uploading profile photo:', error);
      toast({
        title: 'Could not update profile photo',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsUploadingAvatar(false);
      input.value = '';
    }
  };

  const handleRemoveAvatar = async () => {
    if (!user?.id) return;
    if (await needsInternet('Profile photo remove')) return;
    setIsUploadingAvatar(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({
        data: { avatar_url: null, avatar_path: null },
      });
      if (updateError) throw updateError;

      const avatarPath = user.user_metadata?.avatar_path;
      if (typeof avatarPath === 'string' && avatarPath.startsWith(`${user.id}/`)) {
        const { error: removeError } = await supabase.storage.from('avatars').remove([avatarPath]);
        if (removeError) {
          toast({
            title: 'Profile photo removed',
            description: 'The image could not be removed from storage.',
            variant: 'destructive',
          });
          return;
        }
      }

      toast({ title: 'Profile photo removed' });
    } catch (error) {
      console.error('Error removing profile photo:', error);
      toast({
        title: 'Could not remove profile photo',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleChangePassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (!user?.email) {
      toast({
        title: 'Unable to change password',
        description: 'Your account does not have an email address.',
        variant: 'destructive',
      });
      return;
    }

    const failPassword = (fieldId: string, message: string) => {
      setPasswordFieldError({ fieldId, message });
      window.setTimeout(() => {
        const element = document.getElementById(fieldId);
        element?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        element?.focus({ preventScroll: true });
      }, 50);
    };
    setPasswordFieldError(null);
    if (!currentPassword) {
      failPassword('current-password', 'Enter your current password.');
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      failPassword('new-password', 'Use a password between 8 and 128 characters.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      failPassword('confirm-new-password', 'Enter the same new password in both fields.');
      return;
    }
    if (currentPassword === newPassword) {
      failPassword('new-password', 'Your new password must be different from your current password.');
      return;
    }

    if (await needsInternet('Change password')) return;
    setIsChangingPassword(true);
    try {
      const { error: verificationError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: currentPassword,
      });

      if (verificationError) {
        setPasswordFieldError({ fieldId: 'current-password', message: 'Check your current password and try again.' });
        document.getElementById('current-password')?.focus();
        return;
      }

      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;

      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setShowChangePassword(false);
      toast({ title: 'Password changed successfully' });
    } catch (error) {
      console.error('Error changing password:', error);
      toast({
        title: 'Could not change password',
        description: error instanceof Error ? error.message : 'Please try again.',
        variant: 'destructive',
      });
    } finally {
      setIsChangingPassword(false);
    }
  };

  const runExport = async (action: 'download' | 'drive', pending: number) => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      // Throws if ANY part could not be read — no partial file, no
      // false "Success". The pending count is stamped into the file.
      const data = await database.dataExport.exportAllData(pending);
      const countsText = formatBackupCounts(data.counts || getBackupCounts(data));
      const pendingNote = pending > 0 ? ` ${pending} unsynced phone change${pending === 1 ? '' : 's'} NOT included.` : '';
      if (action === 'download') {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `xpenzy-backup-${istToday()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        toast({
          title: 'Backup downloaded',
          description: `${countsText}.${pendingNote} Keep this file safe.`,
        });
      } else {
        const file = await uploadBackupToDrive(data);
        const now = new Date().toISOString();
        localStorage.setItem('xpenzy-last-drive-backup', now); setLastDriveBackup(now); setDriveAccount(file.driveAccount || localStorage.getItem('xpenzy-drive-account'));
        toast({ title: 'Saved to Google Drive', description: `${file.name || 'Xpenzy backup uploaded.'} ${countsText}.${pendingNote}` });
      }
    } catch (error) {
      console.error('Error exporting data:', error);
      toast({
        title: action === 'drive' ? 'Google Drive backup failed' : 'Backup failed',
        description: error instanceof Error ? error.message : 'Backup was NOT created. Please try again.',
        variant: 'destructive',
      });
    } finally { setIsExporting(false); }
  };

  const requestExport = async (action: 'download' | 'drive') => {
    if (await needsInternet(action === 'drive' ? 'Google Drive backup' : 'Backup download')) return;
    const pending = pendingCount();
    if (pending > 0) { setPendingExportWarning({ action, count: pending }); return; }
    await runExport(action, 0);
  };
  const handleExportData = () => void requestExport('download');
  const handleDriveBackup = () => void requestExport('drive');

  const handleDriveRestore = async () => {
    if (await needsInternet('Google Drive restore')) return;
    try {
      const { backup, name, createdTime, driveAccount: account } = await downloadLatestBackupFromDrive();
      if (!backup || (!Array.isArray(backup.expenses) && !Array.isArray(backup.income))) throw new Error('Latest Drive file is not an Xpenzy backup');
      setRestoreResult(null);
      setRestoreSource({ kind: 'Google Drive', fileName: name, fileDate: createdTime, driveAccount: account });
      setRestorePreview(backup);
    } catch (error) {
      toast({ title: 'Google Drive restore failed', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
    }
  };

  const handleRestoreFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    try {
      const parsed = JSON.parse(await file.text());
      if (!parsed || (!Array.isArray(parsed.expenses) && !Array.isArray(parsed.income))) throw new Error('Not an Xpenzy backup file');
      setRestoreResult(null);
      setRestoreSource({ kind: 'Backup file', fileName: file.name, fileDate: new Date(file.lastModified).toISOString() });
      setRestorePreview(parsed);
    } catch {
      toast({ title: 'Invalid backup file', description: 'Choose the JSON file downloaded from Xpenzy backup.', variant: 'destructive' });
    }
  };
  const confirmRestore = async () => {
    if (await needsInternet('Backup restore')) return;
    if (!restorePreview || isRestoring) return;
    setIsRestoring(true);
    try {
      const result: any = await database.dataExport.restoreBackup(restorePreview);
      setRestoreResult(result);
    } catch (error) {
      toast({ title: 'Restore failed', description: error instanceof Error ? error.message : 'Please try again.', variant: 'destructive' });
    } finally { setIsRestoring(false); }
  };

  const handleResetAllData = async () => {
    if (await needsInternet('Reset financial data')) return;
    if (!user?.email) {
      toast({
        title: 'Unable to verify your account',
        description: 'Your signed-in account does not have an email address.',
        variant: 'destructive',
      });
      return;
    }

    if (!resetPassword) {
      toast({
        title: 'Password required',
        description: 'Enter your account password to continue.',
        variant: 'destructive',
      });
      return;
    }

    setIsResettingData(true);
    try {
      const { error: verificationError } = await supabase.auth.signInWithPassword({
        email: user.email,
        password: resetPassword,
      });
      if (verificationError) {
        toast({
          title: 'Password verification failed',
          description: 'Check your account password and try again. No data was deleted.',
          variant: 'destructive',
        });
        return;
      }

      await database.dataExport.resetAllData();
      resetFinancialData();
      setShowResetDialog(false);
      setResetPassword('');
      toast({
        title: "Financial data reset",
        description: "Your accounts, transactions, savings, investments, budgets, reminders, and AI history have been deleted.",
      });
    } catch (error) {
      console.error('Error resetting data:', error);
      toast({
        title: "Could not finish resetting financial data",
        description: error instanceof Error ? error.message : "Some data may already have been deleted. Retry to remove the remaining data.",
        variant: "destructive",
      });
    } finally {
      setIsResettingData(false);
    }
  };

  const restoreFailedCount = restoreResult
    ? Object.entries(restoreResult).filter(([k]) => k.endsWith('_failed')).reduce((sum, [, v]: any) => sum + Number(v), 0)
    : 0;
  const restoreUnlinkedCount = Number(restoreResult?._unlinkedRows || 0);
  const restoreClean = restoreFailedCount === 0 && restoreUnlinkedCount === 0;
  const restoreTotal = restoreResult
    ? Object.entries(restoreResult)
      .filter(([k]) => !k.startsWith('_') && !k.endsWith('_failed') && !k.endsWith('_unlinked'))
      .reduce((sum, [, v]: any) => sum + Number(v), 0)
    : 0;
  const closeRestoreDialog = () => { setRestorePreview(null); setRestoreSource(null); setRestoreResult(null); };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3 p-4 pb-24 sm:space-y-4 animate-fade-in sm:p-6 lg:grid lg:max-w-6xl lg:grid-cols-2 lg:items-start lg:gap-4 lg:space-y-0 lg:pb-10 [&>*]:min-w-0">
      {/* Header */}
      <div className="flex items-center justify-between gap-3 overflow-hidden rounded-[28px] lg:col-span-2 bg-[linear-gradient(135deg,#0f2a23,#214b40_70%,#2da66a)] p-5 text-white shadow-lg">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight">{t('settings')}</h1>
          
        </div>
      </div>

      {!online && (
        <p className="rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm lg:col-span-2">
          Offline — showing settings saved on this device. Changes here save on this phone and sync when internet returns.
        </p>
      )}

      {/* Profile Section */}
      <Card className="min-w-0 overflow-hidden rounded-[24px] border-border/70 bg-card shadow-sm lg:col-span-2">
        <CardContent className="p-4">
          <div className="flex items-center gap-4">
            <div className="relative shrink-0">
              <Avatar className="h-16 w-16">
                <AvatarImage
                  src={user?.user_metadata?.avatar_url}
                  alt={user?.user_metadata?.display_name || 'Profile photo'}
                />
                <AvatarFallback>
                  {(user?.user_metadata?.display_name || 'U').slice(0, 1).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <Button
                type="button"
                variant="secondary"
                size="icon"
                className="absolute -bottom-1 -right-1 h-8 w-8 rounded-full border-2 border-card shadow-sm"
                onClick={() => avatarInputRef.current?.click()}
                disabled={isUploadingAvatar}
                aria-label="Change profile photo"
                title="Change profile photo"
              >
                {isUploadingAvatar
                  ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  : <Camera className="h-4 w-4" aria-hidden />}
              </Button>
            </div>
            <Input
              ref={avatarInputRef}
              id="profile-photo-upload"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="sr-only"
              onChange={handleAvatarUpload}
              disabled={isUploadingAvatar}
              aria-label="Upload profile photo"
            />
            <div className="flex-1">
              <p className="font-medium text-foreground">
                {cachedDisplayName || user?.user_metadata?.display_name || 'User'}
              </p>
              <p className="break-all text-sm text-muted-foreground">
                {user?.email || ''}
              </p>
            </div>
            <Button 
              variant="ghost" 
              size="icon"
              onClick={() => {
                const initialName = cachedDisplayName || user?.user_metadata?.display_name || '';
                setDisplayName(initialName);
                setProfileInitialName(initialName);
                setShowEditProfile(true);
              }}
            >
              <Edit className="w-4 h-4" />
            </Button>
          </div>
        </CardContent>
      </Card>

      <div className="lg:col-span-2">
        <button type="button" onClick={() => setAccountsOpen(!accountsOpen)} aria-expanded={accountsOpen}
          className="flex w-full items-center justify-between gap-3 rounded-[24px] border border-border/70 bg-card p-4 text-left shadow-sm active:scale-[0.99]">
          <div><p className="font-medium">{t('accounts')}</p>
          <p className="text-sm text-muted-foreground">{financialData.accounts.filter((a) => a.isActive).length} active account{financialData.accounts.filter((a) => a.isActive).length === 1 ? '' : 's'} · bank, wallet, cash</p></div>
          <span className="text-lg text-muted-foreground">{accountsOpen ? '⌃' : '›'}</span>
        </button>
        {accountsOpen && <div className="mt-2"><AccountManagement /></div>}
      </div>

      <div className="lg:col-span-2">
        <button type="button" onClick={() => setSecurityOpen(!securityOpen)} aria-expanded={securityOpen} className="flex w-full items-center justify-between gap-3 rounded-[24px] border border-border/70 bg-card p-4 text-left shadow-sm active:scale-[0.99]">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><LockKeyhole className="h-5 w-5" /></span>
            <div><p className="font-medium">{t('security')}</p><p className="text-sm text-muted-foreground">App Lock, change password, sign out devices</p></div>
          </div>
          <span className="text-lg text-muted-foreground">{securityOpen ? '⌃' : '›'}</span>
        </button>
        {securityOpen && <div className="mt-2"><Security embedded onChangePassword={() => setShowChangePassword(true)} /></div>}
      </div>
      <div className="overflow-hidden rounded-[24px] border border-border/70 bg-card shadow-sm">
        <button type="button" onClick={() => setLanguageOpen(!languageOpen)} aria-expanded={languageOpen}
          className="flex w-full items-center justify-between gap-3 p-4 text-left active:scale-[0.99]">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Languages className="h-5 w-5" /></span>
            <div className="min-w-0"><p className="font-medium">{t('language')}</p><p className="text-sm text-muted-foreground">{t('languageHint')}</p></div>
          </div>
          <span className="flex shrink-0 items-center gap-1 text-sm text-muted-foreground">
            {languageOptions.find((o) => o.value === language)?.native}
            <span className="text-lg">{languageOpen ? '⌃' : '›'}</span>
          </span>
        </button>
        {languageOpen && (
          <div className="border-t border-border/60 p-2" role="listbox" aria-label={t('language')}>
            {languageOptions.map((o) => (
              <button key={o.value} type="button" role="option" aria-selected={language === o.value}
                onClick={() => { setLanguage(o.value); setLanguageOpen(false); }}
                className={`flex min-h-11 w-full items-center justify-between gap-3 rounded-xl px-3 py-2 text-left text-sm ${language === o.value ? 'bg-primary/10 font-semibold text-primary' : 'text-foreground'}`}>
                <span>{o.native}</span>
                {language === o.value && <Check className="h-4 w-4 shrink-0" />}
              </button>
            ))}
          </div>
        )}
      </div>
      <EmailAutoAdd onOpenWaiting={() => onNavigate?.('waiting')} />
      <div className="rounded-[24px] border border-border/70 bg-card p-4 shadow-sm">
        <div className="flex items-center gap-3">
          {(resolvedTheme || theme) === 'dark' ? <Moon className="h-5 w-5" /> : <Sun className="h-5 w-5" />}
          <div><p className="font-medium">{t('appearance')}</p><p className="text-sm text-muted-foreground">Auto follows your mobile</p></div>
        </div>
        <div className="mt-3 grid grid-cols-3 gap-2">
          {([['light','☀️ Light'],['dark','🌙 Dark'],['system','📱 Auto']] as const).map(([value,label]) => (
            <button key={value} type="button" onClick={() => setTheme(value)} className={`rounded-full px-3 py-2 text-sm font-medium ${theme === value ? 'bg-primary text-primary-foreground' : 'bg-muted text-foreground'}`}>{label}</button>
          ))}
        </div>
      </div>
      <button type="button" data-tour="replay-tour" onClick={() => window.dispatchEvent(new Event(REPLAY_TOUR_EVENT))}
        className="flex w-full items-center justify-between gap-3 rounded-[24px] border border-border/70 bg-card p-4 text-left shadow-sm active:scale-[0.99]">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Play className="h-5 w-5" /></span>
          <div><p className="font-medium">Replay tour</p><p className="text-sm text-muted-foreground">See the new user tour again</p></div>
        </div>
        <span className="text-lg text-muted-foreground">›</span>
      </button>
      <div className="lg:col-span-2">
        <button type="button" onClick={() => setColorsOpen(!colorsOpen)} aria-expanded={colorsOpen} className="flex w-full items-center justify-between gap-3 rounded-[24px] border border-border/70 bg-card p-4 text-left shadow-sm">
          <div><p className="font-medium">Card colours</p><p className="text-sm text-muted-foreground">Choose top card colour for each page</p></div>
          <span className="text-lg text-muted-foreground">{colorsOpen ? '⌃' : '›'}</span>
        </button>
        {colorsOpen && (
          <div className="mt-2 space-y-4 rounded-[24px] border border-border/70 bg-card p-4 shadow-sm">
            <div>
              <p className="mb-2 text-sm font-medium">Background design</p>
              <div className="flex flex-wrap gap-2">
                {[
                  ['plain', 'Plain'], ['glow', 'Colour glow'], ['gradient', 'Soft gradient'],
                  ['dots', 'Dots'], ['waves', 'Colour waves'],
                ].map(([id, label]) => (
                  <button key={id} type="button"
                    onClick={() => { localStorage.setItem('xpenzy-bg-style', id); window.dispatchEvent(new Event('xpenzy-bg-glow')); setColorTick((t) => t + 1); }}
                    className={`h-10 rounded-full px-3 text-sm ${(localStorage.getItem('xpenzy-bg-style') || 'glow') === id ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="h-11 flex-1" onClick={() => { const first = getCardConfig('home'); (Object.keys(CARD_PAGE_LABELS) as CardPage[]).forEach((pg) => setCardConfig(pg, first)); setColorTick((t) => t + 1); }}>Same style for all pages</Button>
              <Button variant="outline" className="h-11 flex-1" onClick={() => { (Object.keys(CARD_PAGE_LABELS) as CardPage[]).forEach(resetCardConfig); setColorTick((t) => t + 1); }}>Reset all</Button>
            </div>
            {(Object.keys(CARD_PAGE_LABELS) as CardPage[]).map((page) => {
              const config = cardDrafts[page] || getCardConfig(page);
              const update = (patch: Partial<typeof config>) => setCardDrafts((drafts) => ({ ...drafts, [page]: { ...config, ...patch } }));
              const dirty = Boolean(cardDrafts[page]);
              return (
                <div key={page} className="space-y-2 border-b border-border/60 pb-4 last:border-0 last:pb-0">
                  <div className="overflow-hidden rounded-2xl p-3" style={cardStyleFromConfig(config)}>
                    <p className="text-sm font-bold">{CARD_PAGE_LABELS[page]}</p>
                    <p className="text-[11px] uppercase tracking-wider opacity-60">Preview</p>
                    <p className="text-xl font-extrabold tabular-nums">₹6,068</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {CARD_COLORS.map((color) => (
                      <button key={color.id} type="button" aria-label={`${CARD_PAGE_LABELS[page]} ${color.label}`}
                        onClick={() => update({ colorId: color.id })}
                        className={`h-9 w-9 rounded-full border-2 ${config.colorId === color.id ? 'border-primary ring-2 ring-primary/40' : 'border-border'}`}
                        style={{ background: color.gradient }} />
                    ))}
                    <label className={`flex h-9 cursor-pointer items-center gap-1 rounded-full border-2 px-2 text-xs font-semibold ${config.colorId === 'custom' ? 'border-primary' : 'border-border'}`}>
                      <input type="color" aria-label={`${CARD_PAGE_LABELS[page]} custom colour`} value={config.customHex}
                        onChange={(e) => update({ colorId: 'custom', customHex: e.target.value })} className="h-6 w-8 cursor-pointer" />
                      Custom
                    </label>
                    <input aria-label={`${CARD_PAGE_LABELS[page]} hex code`} value={config.customHex}
                      onChange={(e) => { if (/^#[0-9a-fA-F]{6}$/.test(e.target.value)) update({ colorId: 'custom', customHex: e.target.value }); }}
                      className="h-9 w-24 rounded-lg border border-border bg-background px-2 text-xs" />
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <label className="flex items-center justify-between rounded-xl bg-muted/50 px-3 py-2">Gradient
                      <Switch checked={config.gradient} onCheckedChange={(v) => update({ gradient: v })} aria-label="Gradient" /></label>
                    <label className="flex items-center justify-between rounded-xl bg-muted/50 px-3 py-2">Border
                      <Switch checked={config.border} onCheckedChange={(v) => update({ border: v })} aria-label="Border" /></label>
                  </div>
                  {config.border && (
                    <div className="flex items-center gap-2 text-sm">
                      <span>Border colour</span>
                      <input type="color" aria-label="Border colour" value={config.borderHex} onChange={(e) => update({ borderHex: e.target.value })} className="h-9 w-12 cursor-pointer" />
                      {[1, 2, 3].map((w) => (
                        <button key={w} type="button" onClick={() => update({ borderWidth: w })}
                          className={`h-9 rounded-lg px-3 ${config.borderWidth === w ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>{w}px</button>
                      ))}
                    </div>
                  )}
                  <div className="flex items-center gap-3 text-sm">
                    <span className="shrink-0">Transparent</span>
                    <input type="range" min={0} max={100} step={5} value={config.opacity ?? 100}
                      aria-label="Card transparency"
                      onChange={(e) => update({ opacity: Number(e.target.value) })} className="w-full accent-primary" />
                    <span className="w-12 shrink-0 text-right tabular-nums">{config.opacity ?? 100}%</span>
                  </div>
                  <div className="flex items-center gap-2 text-sm">
                    <span className="mr-1">Font</span>
                    {(['auto', 'white', 'black'] as const).map((font) => (
                      <button key={font} type="button" onClick={() => update({ font })}
                        className={`h-9 rounded-full px-3 capitalize ${config.font === font ? 'bg-primary text-primary-foreground' : 'bg-muted'}`}>{font}</button>
                    ))}
                    <button type="button" className="ml-auto h-9 rounded-full bg-muted px-3" onClick={() => { resetCardConfig(page); setCardDrafts((drafts) => { const next = { ...drafts }; delete next[page]; return next; }); setColorTick((t) => t + 1); }}>Reset</button>
                  </div>
                  {dirty && (
                    <div className="flex gap-2">
                      <Button className="h-11 flex-1" onClick={() => { setCardConfig(page, config); setCardDrafts((drafts) => { const next = { ...drafts }; delete next[page]; return next; }); setColorTick((t) => t + 1); }}>Save {CARD_PAGE_LABELS[page]}</Button>
                      <Button variant="outline" className="h-11 flex-1" onClick={() => setCardDrafts((drafts) => { const next = { ...drafts }; delete next[page]; return next; })}>Cancel</Button>
                    </div>
                  )}
                  <Button variant="outline" className="h-11 w-full" onClick={() => { (Object.keys(CARD_PAGE_LABELS) as CardPage[]).forEach((pg) => setCardConfig(pg, config)); setCardDrafts({}); setColorTick((t) => t + 1); }}>
                    Apply this style to all pages
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 rounded-[24px] border border-border/70 bg-card p-4 shadow-sm">
        <div><p className="font-medium">Default payment mode</p><p className="text-sm text-muted-foreground">Used first in Add Expense</p></div>
        <select defaultValue={localStorage.getItem('xpenzy:last-payment-mode') || 'UPI'}
          onChange={(e) => localStorage.setItem('xpenzy:last-payment-mode', e.target.value)}
          className="h-11 rounded-xl border border-input bg-background px-3 text-sm" aria-label="Default payment mode">
          {['UPI', 'Cash', 'Card', 'Bank Transfer', 'Net Banking'].map((mode) => <option key={mode} value={mode}>{mode}</option>)}
        </select>
      </div>
      <div className="lg:col-span-2">
        <button type="button" onClick={() => setNotificationsOpen(!notificationsOpen)} aria-expanded={notificationsOpen}
          className="flex w-full items-center justify-between gap-3 rounded-[24px] border border-border/70 bg-card p-4 text-left shadow-sm active:scale-[0.99]">
          <div><p className="font-medium">Notifications</p>
          <p className="text-sm text-muted-foreground">Daily reminder, budget and due alerts</p></div>
          <span className="text-lg text-muted-foreground">{notificationsOpen ? '⌃' : '›'}</span>
        </button>
        {notificationsOpen && <div className="mt-2"><NotificationSettings /></div>}
      </div>

      <div className="lg:col-span-2">
        <button type="button" onClick={() => setReviewOpen(!reviewOpen)} aria-expanded={reviewOpen}
          className="relative flex w-full items-center justify-between gap-3 overflow-hidden rounded-[24px] bg-gradient-to-br from-[#0a1f18] via-[#0d2b20] to-[#07130f] p-4 text-left text-white shadow-lg shadow-emerald-950/20 ring-1 ring-emerald-300/20 transition active:scale-[0.99]">
          <span aria-hidden className="pointer-events-none absolute -top-14 right-10 h-32 w-32 rounded-full bg-amber-400/20 blur-3xl" />
          <div className="relative flex items-center gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-amber-300 to-amber-500 shadow-lg shadow-amber-500/30"><Star className="h-5 w-5 fill-emerald-950 text-emerald-950" /></span>
            <div><p className="font-poppins font-bold">Review Xpenzy</p>
            <p className="text-sm text-emerald-50/70">Tap stars and write your review</p></div>
          </div>
          <span className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/10 text-lg text-amber-200">{reviewOpen ? '⌃' : '›'}</span>
        </button>
        {reviewOpen && (
          <div className="mt-2">
            <ReviewXpenzy displayName={cachedDisplayName || user?.user_metadata?.display_name || 'Xpenzy user'} />
          </div>
        )}
      </div>

      {/* AI Personalization */}
      <Card className="min-w-0 overflow-hidden rounded-[24px] border-border/70 bg-card shadow-sm lg:col-span-2">
        <CardHeader>
          <CardTitle className="text-lg font-semibold flex items-center gap-2">
            <Sparkles className="w-5 h-5" />
            AI Personalization
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="font-medium">Remember my preferences</p>
            </div>
            <Switch
              checked={aiMemoryEnabled}
              onCheckedChange={handleAIMemoryChange}
              disabled={isLoading || isUpdatingAIMemory}
              aria-label="Remember my preferences"
            />
          </div>

          <Separator />

          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <p className="font-medium">Saved memories ({aiMemories.length}){!online ? ' · last known' : ''}</p>
            </div>
            <Button
              variant="outline"
              className="h-11"
              onClick={() => { void handleClearAIMemories(); }}
              disabled={isLoading || isUpdatingAIMemory || aiMemories.length === 0}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Clear
            </Button>
          </div>
        </CardContent>
      </Card>


      {/* Privacy & Data */}
      <Card className="min-w-0 overflow-hidden rounded-[24px] border-border/70 bg-card shadow-sm lg:col-span-2">
        <button type="button" onClick={() => setDataOpen(!dataOpen)} aria-expanded={dataOpen} className="flex w-full items-center justify-between gap-3 p-4 text-left">
          <span className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary/10 text-primary"><Shield className="h-5 w-5" /></span>
            <span><span className="block font-medium">Data & Privacy</span>
            <span className="block text-sm text-muted-foreground">Backup, legal, support, delete account</span></span>
          </span>
          <span className="text-lg text-muted-foreground">{dataOpen ? '⌃' : '›'}</span>
        </button>
        {dataOpen && (<CardContent className="space-y-3 pt-0">
          <div className="rounded-2xl bg-muted/50 p-3 text-sm">
            <p className="font-medium">Google Drive backup (manual)</p>
            <p className="mt-0.5 text-muted-foreground">Backup happens only when you tap Backup to Google Drive — Xpenzy cannot upload silently. Choose a reminder below and the app will remind you here and on the home screen when a backup is due.</p>
            <p className="mt-0.5 text-muted-foreground">{driveAccount ? `Connected account: ${driveAccount}` : 'No Google account connected yet.'}</p>
            <p className="mt-0.5 text-muted-foreground">{lastDriveBackup ? `Last backup: ${new Date(lastDriveBackup).toLocaleString('en-IN')}` : 'Not backed up to Drive yet. Tap Backup to Google Drive to start.'}</p>
            {(() => {
              const reminder = driveBackupReminderState({
                period: drivePeriod, lastBackupAt: lastDriveBackup,
                driveConnected: Boolean(driveAccount), now: new Date(),
              });
              if (reminder.due) {
                return (
                  <div className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                    <p className="font-medium">Drive backup is due</p>
                    <p className="mt-0.5 text-muted-foreground">
                      {reminder.daysSinceLastBackup === null
                        ? 'No Drive backup is recorded for this account yet.'
                        : `Last Drive backup was ${reminder.daysSinceLastBackup} day${reminder.daysSinceLastBackup === 1 ? '' : 's'} ago.`}
                    </p>
                    <Button variant="outline" className="mt-2 h-11 w-full justify-start" disabled={!isGoogleDriveConfigured() || isExporting} onClick={() => void handleDriveBackup()}>
                      <Upload className="w-4 h-4 mr-3" /> Backup to Google Drive now
                    </Button>
                  </div>
                );
              }
              if (drivePeriod !== 'off' && reminder.nextDueAt) {
                return <p className="mt-0.5 text-muted-foreground">Next backup reminder: {reminder.nextDueAt.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}</p>;
              }
              return null;
            })()}
            <div className="mt-2 flex items-center gap-2">
              <span className="text-muted-foreground">Remind me:</span>
              <select value={drivePeriod} aria-label="Drive backup reminder period" className="h-10 rounded-xl border border-border bg-background px-2"
                onChange={(e) => { const period = normalizeDrivePeriod(e.target.value); setDrivePeriod(period); localStorage.setItem('xpenzy-drive-backup-period', period); }}>
                <option value="off">Off</option><option value="daily">Daily</option>
                <option value="weekly">Weekly</option><option value="monthly">Monthly</option>
              </select>
            </div>
          </div>
          <Button 
            variant="outline" 
            className="w-full justify-start h-12"
            onClick={handleExportData}
            disabled={isExporting}
          >
            <Download className="w-4 h-4 mr-3" />
            {isExporting ? 'Preparing backup…' : 'Download backup'}
          </Button>
          <input ref={restoreInputRef} type="file" accept="application/json,.json" className="hidden" onChange={handleRestoreFile} aria-label="Choose backup file" />
          <Button variant="outline" className="w-full justify-start h-12" onClick={() => restoreInputRef.current?.click()}>
            <Upload className="w-4 h-4 mr-3" />
            Restore backup
          </Button>
          <Button variant="outline" className="w-full justify-start h-12" disabled={!isGoogleDriveConfigured() || isExporting} onClick={() => void handleDriveBackup()}>
            <Upload className="w-4 h-4 mr-3" />
            {isGoogleDriveConfigured() ? 'Backup to Google Drive' : 'Google Drive backup (setup pending)'}
          </Button>
          <Button variant="outline" className="w-full justify-start h-12" disabled={!isGoogleDriveConfigured()}
            title={isGoogleDriveConfigured() ? 'Restore from Google Drive' : 'Google Drive is not set up yet'}
            onClick={() => void handleDriveRestore()}>
            <Download className="w-4 h-4 mr-3" />
            {isGoogleDriveConfigured() ? 'Restore from Google Drive' : 'Restore from Google Drive (setup pending)'}
          </Button>
          
          {([
            ['Privacy Policy', 'privacy'],
            ['Terms of Service', 'terms'],
            ['Refund & Cancellation Policy', 'refund'],
          ] as [string, LegalPageType][]).map(([label, type]) => (
            <Button key={type} variant="outline" className="w-full justify-start h-12" onClick={() => setLegalDialog(type)}>
              <FileText className="w-4 h-4 mr-3" />
              {label}
            </Button>
          ))}
          <LegalDialog type={legalDialog} onClose={() => setLegalDialog(null)} />

          <Button variant="outline" className="w-full justify-start h-12" asChild>
            <a href="mailto:support@xpenzy.in?subject=Xpenzy%20support">
              <FileText className="w-4 h-4 mr-3" />
              Contact support
            </a>
          </Button>
          
          <p className="pt-2 text-xs font-semibold uppercase tracking-wide text-destructive">Danger zone</p>
          <Button
            variant="destructive"
            className="w-full justify-start h-12"
            onClick={() => setShowResetDialog(true)}
          >
            <Trash2 className="w-4 h-4 mr-3" />
            Reset Financial Data
          </Button>

          <div className="rounded-xl border border-destructive/30 p-4">
            <p className="font-medium text-foreground">Delete account</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Permanently delete your login and all your data. We confirm with a code emailed to you.
            </p>
            <Button
              variant="destructive"
              className="mt-3 w-full justify-start h-12"
              onClick={() => setShowDeleteAccountDialog(true)}
            >
              <Trash2 className="w-4 h-4 mr-3" />
              Delete account
            </Button>
          </div>
          <DeleteAccountDialog
            open={showDeleteAccountDialog}
            onOpenChange={setShowDeleteAccountDialog}
            email={user?.email}
          />
        </CardContent>)}
      </Card>

      <Card id="app-updates" className="min-w-0 scroll-mt-24 lg:col-span-2 overflow-hidden rounded-[24px] border-border/70 bg-card shadow-sm">
        <CardHeader>
          <CardTitle className="text-lg font-semibold flex items-center gap-2">
            <RefreshCw className="w-5 h-5" />
            App updates
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                {updateStatus === 'checking' || updateStatus === 'updating'
                  ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  : updateStatus === 'available'
                    ? <Download className="h-4 w-4" aria-hidden />
                    : <Check className="h-4 w-4" aria-hidden />}
              </div>
              <div>
                <p className="text-sm font-semibold text-foreground">
                  {!online
                    ? 'App updates need internet'
                    : updateStatus === 'available'
                    ? 'A new Xpenzy update is ready'
                    : updateStatus === 'updating'
                      ? 'Updating Xpenzy…'
                      : updateStatus === 'checking'
                        ? 'Checking for app updates…'
                        : updateStatus === 'error'
                          ? 'Could not check for updates'
                          : updateStatus === 'unsupported'
                            ? 'App updates are unavailable in this browser'
                            : 'Xpenzy is up to date'}
                </p>
                <p className="text-xs text-muted-foreground">
                  {updateStatus === 'available'
                    ? 'Install the latest version now.'
                    : updateStatus === 'error'
                      ? 'The update could not finish. Check your connection and try again.'
                      : updateStatus === 'current'
                        ? 'You’re using the latest version available.'
                        : updateStatus === 'updating'
                          ? 'Activating the update. The app will restart automatically.'
                          : 'Updates are checked automatically when the app is opened.'}
                </p>
              </div>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:shrink-0">
              <Button
                variant="outline"
                onClick={() => { void checkForUpdates(); }}
                disabled={!online || updateStatus === 'checking' || updateStatus === 'updating'}
                className="h-11 w-full sm:w-auto sm:flex-none"
              >
                {updateStatus === 'checking'
                  ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  : <RefreshCw className="mr-2 h-4 w-4" aria-hidden />}
                {updateStatus === 'error' ? 'Try again' : 'Check for updates'}
              </Button>
              {updateStatus === 'available' ? (
                <Button onClick={applyUpdate} className="h-11 w-full sm:w-auto sm:flex-none">
                  <Download className="mr-2 h-4 w-4" aria-hidden />
                  Refresh &amp; update
                </Button>
              ) : updateStatus === 'updating' ? (
                <Button disabled className="h-11 w-full sm:w-auto sm:flex-none">
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                  Restarting…
                </Button>
              ) : null}
            </div>
          </div>
          <div className="rounded-2xl bg-muted/50 px-4 py-3 text-sm">
            <p className="font-semibold text-foreground">
              Current version {CURRENT_WHATS_NEW.version}
              <span className="font-normal text-muted-foreground"> · build {__APP_BUILD_ID__}</span>
            </p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Updated {new Date(__APP_BUILD_DATE__).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })}
              {lastCheckedAt
                ? ` · Last checked ${new Date(lastCheckedAt).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Kolkata' })}`
                : ' · Updates are checked automatically when the app opens'}
            </p>
          </div>
          <p className="text-xs text-muted-foreground">
            When a new update is ready, Xpenzy sends one notification if
            notifications are allowed on this phone. Tap it to come here.
          </p>
          <div>
            <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden />
              What&apos;s new{updateStatus === 'available' ? ' in the update' : ''}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Version {whatsNew.version} · {whatsNew.date} — {whatsNew.title}
            </p>
            <ul className="mt-2 space-y-1.5">
              {whatsNew.items.map((item) => (
                <li key={item} className="flex gap-2 text-sm text-muted-foreground">
                  <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
          {history.length > 1 && (
            <p className="text-xs text-muted-foreground">
              Previous versions on this phone: {history.filter((e,i,a)=>a.findIndex(x=>x.version===e.version)===i).slice(1, 4).map((entry) => `${entry.version} (${new Date(entry.installedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' })})`).join(' · ')}
            </p>
          )}
          {historyError && (
            <p className="text-xs text-muted-foreground">Update history could not be saved on this phone.</p>
          )}
          {(() => {
            const diagnostic = readLoadDiagnostic();
            if (!diagnostic) return null;
            const first = diagnostic.failures[0];
            return (
              <p className="text-xs text-muted-foreground">
                Last data load issue: {new Date(diagnostic.at).toLocaleString('en-IN')}
                {first ? ` · ${first.collection}${first.code ? ` (${first.code})` : ''}: ${first.message}` : ''}
              </p>
            );
          })()}
        </CardContent>
      </Card>

      <p className="pt-2 text-center lg:col-span-2 text-xs text-muted-foreground">Xpenzy · Version {CURRENT_WHATS_NEW.version}</p>

      <AlertDialog open={Boolean(pendingExportWarning)} onOpenChange={(open) => { if (!open) setPendingExportWarning(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Some changes are not synced yet</AlertDialogTitle>
            <AlertDialogDescription>
              {pendingExportWarning?.count} change{pendingExportWarning?.count === 1 ? '' : 's'} saved on this phone
              {pendingExportWarning?.count === 1 ? ' has' : ' have'} not reached your account yet, so
              {pendingExportWarning?.count === 1 ? ' it' : ' they'} will NOT be in this backup.
              Best: connect to the internet, wait for sync to finish, then back up.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel — sync first</AlertDialogCancel>
            <AlertDialogAction onClick={() => {
              const warning = pendingExportWarning;
              setPendingExportWarning(null);
              if (warning) void runExport(warning.action, warning.count);
            }}>
              Continue without them
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <FormDialog
        open={Boolean(restorePreview)}
        onClose={closeRestoreDialog}
        title={restoreResult ? (restoreClean ? 'Backup restored' : 'Backup restored — please check') : 'Restore this backup?'}
        description={restoreResult
          ? `${restoreTotal} item${restoreTotal === 1 ? '' : 's'} restored into ${user?.email || 'your account'}. Close and reopen the app to see everything.`
          : 'Entries will be added to your account. If this backup is from the same account with data already present, duplicates will be created. Best used on a new/empty account.'}
        onSave={() => restoreResult ? closeRestoreDialog() : confirmRestore()}
        saveLabel={restoreResult ? 'Done' : 'Yes, restore backup'}
        savingLabel="Restoring…"
        hideCancel={Boolean(restoreResult)}
        saving={isRestoring}
        size="md"
      >
          {restoreResult ? (() => {
            const failed = Object.entries(restoreResult).filter(([k]) => k.endsWith('_failed')).reduce((sum, [, v]: any) => sum + Number(v), 0);
            const unlinked = Number(restoreResult._unlinkedRows || 0);
            const restoredTotal = Object.entries(restoreResult)
              .filter(([k]) => !k.startsWith('_') && !k.endsWith('_failed') && !k.endsWith('_unlinked'))
              .reduce((sum, [, v]: any) => sum + Number(v), 0);
            const clean = failed === 0 && unlinked === 0;
            return (
              <>
                <div className="space-y-3 text-sm">
                  {unlinked > 0 && (
                    <p className="rounded-xl bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300">
                      {unlinked} entr{unlinked === 1 ? 'y was' : 'ies were'} saved WITHOUT their account / goal link,
                      because that account or goal was not in this backup. The amounts are saved —
                      open those entries and choose the account or goal again.
                    </p>
                  )}
                  {failed > 0 && (
                    <p className="rounded-xl bg-destructive/10 p-3 text-destructive">
                      {failed} item{failed === 1 ? '' : 's'} could not be saved and {failed === 1 ? 'was' : 'were'} skipped.
                      {restoreResult._firstError ? ` First problem: ${restoreResult._firstError}` : ''}
                    </p>
                  )}
                  {clean && <p className="text-muted-foreground">Everything in this backup file was restored with its links intact.</p>}
                </div>
              </>
            );
          })() : restorePreview && (() => {
            const counts = getBackupCounts(restorePreview);
            const missing = missingBackupSections(restorePreview);
            const excludedPending = Number(restorePreview.excludedPendingOfflineCount || 0);
            return (
              <>
                <div className="space-y-3 text-sm">
                  <div className="space-y-1 rounded-xl bg-muted/50 p-3">
                    {restoreSource && <p>Source: <strong>{restoreSource.kind}</strong></p>}
                    {restoreSource?.fileName && <p>File: <strong className="break-all">{restoreSource.fileName}</strong></p>}
                    {restoreSource?.fileDate && <p>File date: {new Date(restoreSource.fileDate).toLocaleString('en-IN')}</p>}
                    {restorePreview.exportedAt && <p>Backup made: {new Date(restorePreview.exportedAt).toLocaleString('en-IN')}</p>}
                    {restoreSource?.kind === 'Google Drive' && (
                      <p>Google Drive account: <strong>{restoreSource.driveAccount || 'could not be read'}</strong></p>
                    )}
                    <p>Backup belongs to: <strong>{restorePreview.user?.email || 'not recorded in this backup'}</strong></p>
                    <p>Will restore into: <strong>{user?.email || 'your signed-in account'}</strong></p>
                  </div>
                  {restorePreview.user?.email && user?.email
                    && restorePreview.user.email.toLowerCase() !== user.email.toLowerCase() && (
                    <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300">
                      ⚠ Different account: this backup belongs to <strong>{restorePreview.user.email}</strong>,
                      but you are signed in as <strong>{user.email}</strong>. Restoring adds that
                      account&apos;s entries into your account — profile name and app settings will
                      also be replaced. Continue only if that is what you want.
                    </p>
                  )}
                  {!restorePreview.user?.email && (
                    <p className="rounded-xl bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300">
                      This backup does not record which account it belongs to. Check the file
                      name and date above before restoring into {user?.email || 'your account'}.
                    </p>
                  )}
                  <p><strong>{totalBackupCount(counts)} items</strong> in this backup:</p>
                  <p className="text-muted-foreground">{formatBackupCounts(counts)}</p>
                  <p className="text-muted-foreground">
                    Profile name and app settings from the backup will replace your current ones.
                    Your login, password and subscription will not change.
                  </p>
                  {missing.length > 0 && (
                    <p className="rounded-xl bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300">
                      Not in this backup file: {missing.join(', ')}. Those will stay as they are now.
                    </p>
                  )}
                  {excludedPending > 0 && (
                    <p className="rounded-xl bg-amber-500/10 p-3 text-amber-700 dark:text-amber-300">
                      When this backup was made, {excludedPending} change{excludedPending === 1 ? '' : 's'} on that phone
                      had not synced yet and {excludedPending === 1 ? 'is' : 'are'} NOT in this file.
                    </p>
                  )}
                </div>
              </>
            );
          })()}
      </FormDialog>

      <FormDialog
        open={Boolean(cropSrc)}
        onClose={() => { if (cropSrc) { URL.revokeObjectURL(cropSrc); setCropSrc(null); } }}
        title="Crop profile photo"
        description="Drag photo to position your face in the circle, zoom if needed."
        onSave={() => confirmCropAndUpload()}
        saveLabel="Use this photo"
        savingLabel="Uploading…"
        saving={isUploadingAvatar}
        dirty={cropZoom !== 1 || cropX !== 50 || cropY !== 50}
        size="sm"
      >
          {cropSrc && (
            <div className="space-y-4">
              <div className="relative mx-auto h-56 w-56 touch-none overflow-hidden rounded-full border-4 border-primary/20"
                onPointerDown={(e) => { cropDragRef.current = { x: e.clientX, y: e.clientY, cropX, cropY }; (e.target as HTMLElement).setPointerCapture(e.pointerId); }}
                onPointerMove={(e) => { const d = cropDragRef.current; if (!d) return;
                  setCropX(Math.max(0, Math.min(100, d.cropX - ((e.clientX - d.x) / 224) * 100)));
                  setCropY(Math.max(0, Math.min(100, d.cropY - ((e.clientY - d.y) / 224) * 100))); }}
                onPointerUp={() => { cropDragRef.current = null; }}
                onPointerCancel={() => { cropDragRef.current = null; }}>
                <canvas ref={cropCanvasRef} width={448} height={448} className="h-full w-full cursor-move" aria-label="Drag photo to adjust" />
              </div>
              <p className="text-center text-xs text-muted-foreground">Drag photo with finger to adjust. Preview is exact final photo.</p>
              <div><Label>Zoom</Label>
                <input type="range" min="1" max="3" step="0.05" value={cropZoom} onChange={(e) => setCropZoom(Number(e.target.value))} className="w-full" aria-label="Zoom" /></div>
              <div><Label>Move left / right</Label>
                <input type="range" min="0" max="100" value={cropX} onChange={(e) => setCropX(Number(e.target.value))} className="w-full" aria-label="Move left right" /></div>
              <div><Label>Move up / down</Label>
                <input type="range" min="0" max="100" value={cropY} onChange={(e) => setCropY(Number(e.target.value))} className="w-full" aria-label="Move up down" /></div>
            </div>
          )}
      </FormDialog>

      {/* Privacy & Security Settings */}

      <FormDialog
        open={showChangePassword}
        onClose={() => {
          setShowChangePassword(false);
          setCurrentPassword('');
          setNewPassword('');
          setConfirmNewPassword('');
          setPasswordFieldError(null);
        }}
        title="Change password"
        description="Enter your current password, then choose a new password with 8 to 128 characters."
        onSubmit={handleChangePassword}
        saveLabel="Update password"
        saving={isChangingPassword}
        dirty={Boolean(currentPassword || newPassword || confirmNewPassword)}
        size="sm"
        noValidate
      >
        <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="current-password">Current password</Label>
              <Input
                id="current-password"
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                required
                maxLength={128}
                disabled={isChangingPassword}
              />
              {passwordFieldError?.fieldId === 'current-password' && <p role="alert" className="text-xs font-medium text-destructive">{passwordFieldError.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-password">New password</Label>
              <Input
                id="new-password"
                type="password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                required
                minLength={8}
                maxLength={128}
                disabled={isChangingPassword}
              />
              {passwordFieldError?.fieldId === 'new-password' && <p role="alert" className="text-xs font-medium text-destructive">{passwordFieldError.message}</p>}
            </div>
            <div className="space-y-2">
              <Label htmlFor="confirm-new-password">Confirm new password</Label>
              <Input
                id="confirm-new-password"
                type="password"
                autoComplete="new-password"
                value={confirmNewPassword}
                onChange={(event) => setConfirmNewPassword(event.target.value)}
                required
                minLength={8}
                maxLength={128}
                disabled={isChangingPassword}
              />
              {passwordFieldError?.fieldId === 'confirm-new-password' && <p role="alert" className="text-xs font-medium text-destructive">{passwordFieldError.message}</p>}
            </div>
        </div>
      </FormDialog>

      {/* Edit Profile Dialog */}
      <FormDialog
        open={showEditProfile}
        onClose={() => setShowEditProfile(false)}
        title="Edit Profile"
        description="Update your display name"
        onSave={() => handleEditProfile()}
        saveLabel="Save Changes"
        saving={isSavingProfile}
        dirty={displayName !== profileInitialName}
        size="sm"
      >
        <div className="space-y-4">
            <div className="flex flex-col items-center gap-3">
              <Avatar className="h-20 w-20">
                <AvatarImage
                  src={user?.user_metadata?.avatar_url}
                  alt={displayName || 'Profile photo'}
                />
                <AvatarFallback>
                  {(displayName || 'U').slice(0, 1).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <div className="flex flex-wrap justify-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  className="h-11"
                  onClick={() => avatarInputRef.current?.click()}
                  disabled={isUploadingAvatar}
                >
                  {isUploadingAvatar
                    ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden />
                    : <ImagePlus className="mr-2 h-4 w-4" aria-hidden />}
                  {isUploadingAvatar ? 'Updating…' : 'Upload photo'}
                </Button>
                {user?.user_metadata?.avatar_path && (
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    onClick={() => { void handleRemoveAvatar(); }}
                    disabled={isUploadingAvatar}
                  >
                    <Trash2 className="mr-2 h-4 w-4" aria-hidden />
                    Remove photo
                  </Button>
                )}
              </div>
              <p className="text-center text-xs text-muted-foreground">
                JPEG, PNG, or WebP. Maximum file size: 2 MB.
              </p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="displayName">Display Name</Label>
              <Input
                id="displayName"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Enter your name"
              />
            </div>
        </div>
      </FormDialog>

      {/* Reset Data Confirmation Dialog */}
      <AlertDialog
        open={showResetDialog}
        onOpenChange={(open) => {
          if (!open && isResettingData) return;
          setShowResetDialog(open);
          if (!open) setResetPassword('');
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reset your financial data?</AlertDialogTitle>
            <AlertDialogDescription>
              This cannot be undone. It permanently deletes your accounts and opening balances, transactions, savings goals, investments, budgets, reminders, account transfers, and AI chat history and memories. Your login, profile, and app preferences will remain. To reset privacy display preferences instead, use Privacy &amp; Security below.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="reset-account-password">Account password</Label>
            <Input
              id="reset-account-password"
              type="password"
              autoComplete="current-password"
              value={resetPassword}
              onChange={(event) => setResetPassword(event.target.value)}
              placeholder="Enter your password to confirm"
              maxLength={128}
              disabled={isResettingData}
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel
              disabled={isResettingData}
              onClick={() => setResetPassword('')}
            >
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction 
              onClick={(event) => {
                event.preventDefault();
                if (!isResettingData && resetPassword) void handleResetAllData();
              }}
              disabled={isResettingData || !resetPassword}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {isResettingData ? 'Resetting…' : 'Yes, reset financial data'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <p className="pb-2 pt-1 text-center lg:col-span-2 text-xs text-muted-foreground">Xpenzy Version 1.0 · © 2027 Xpenzy</p>
    </div>
  );
};
