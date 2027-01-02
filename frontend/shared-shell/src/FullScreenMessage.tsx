import type { ReactNode } from 'react';
import { Box, Container, Paper, Typography } from '@mui/material';

/** Buttons of one screen; under each other where they do not fit side by side. */
export const Actions = ({ children }: { children: ReactNode }) => (
  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5, justifyContent: 'center' }}>{children}</Box>
);

interface MessageProps {
  /** Which screen it is, for tests. */
  id: string;
  icon: ReactNode;
  title: string;
  body: string;
  children: ReactNode;
}

/**
 * One full-screen explanation shown in place of an app that must not open: the competition
 * is in another tab, was deleted, or comes from a newer version. Scrolls when the phone is
 * held sideways.
 */
export function Message({ id, icon, title, body, children }: MessageProps) {
  return (
    <Box component="main" data-tab-gate={id} sx={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', bgcolor: 'background.default', py: 2 }}>
      <Container maxWidth="sm">
        <Paper variant="outlined" sx={{ p: { xs: 2.5, sm: 4 }, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, textAlign: 'center' }}>
          {icon}
          <Typography component="h1" variant="h5">{title}</Typography>
          <Typography>{body}</Typography>
          {children}
        </Paper>
      </Container>
    </Box>
  );
}
