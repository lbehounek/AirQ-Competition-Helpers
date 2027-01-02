import { ButtonBase, CircularProgress } from '@mui/material';

/**
 * Google's own "G", as its branding rules give it: the four standard colours, on white,
 * never recoloured, stretched or shown alone.
 */
function GoogleG() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden focusable="false" style={{ flexShrink: 0, display: 'block' }}>
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export interface GoogleButtonProps {
  /** One of the texts Google allows, in the user's language: "Sign in with Google", "Continue with Google". */
  label: string;
  onClick: () => void;
  disabled?: boolean;
  /** The click is being handled; the button shows it and takes no second one. */
  busy?: boolean;
}

/**
 * The button that starts signing in. Its look is Google's, not ours, and must stay so
 * (developers.google.com/identity/branding-guidelines, read 2027-01-01): light theme, white
 * fill, 1 px border #747775, text #1F1F1F in medium 14/20, the "G" on the left, 40 px high.
 * Google Sans is named first and is used where the system has it; we load no font for it.
 */
export function GoogleButton({ label, onClick, disabled = false, busy = false }: GoogleButtonProps) {
  return (
    <ButtonBase
      data-action="google-sign-in"
      onClick={onClick}
      disabled={disabled || busy}
      sx={{
        height: 40, px: 1.5, gap: 1.25, borderRadius: 1, flexShrink: 0,
        bgcolor: '#FFFFFF', color: '#1F1F1F', border: '1px solid #747775',
        fontFamily: "'Google Sans', Roboto, 'Segoe UI', system-ui, Arial, sans-serif",
        fontSize: 14, lineHeight: '20px', fontWeight: 500, letterSpacing: 0.25, whiteSpace: 'nowrap',
        '&:hover': { bgcolor: '#F8FAFF', boxShadow: '0 1px 2px rgba(60,64,67,0.3)' },
        '&.Mui-focusVisible': { outline: '3px solid #1565C0', outlineOffset: 2 },
        '&.Mui-disabled': { opacity: 0.6 },
      }}
    >
      {busy ? <CircularProgress size={18} sx={{ color: '#5F6368' }} /> : <GoogleG />}
      {label}
    </ButtonBase>
  );
}
