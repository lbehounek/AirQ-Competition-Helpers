import Flag from '@mui/icons-material/Flag';
import Map from '@mui/icons-material/Map';
import PhotoLibrary from '@mui/icons-material/PhotoLibrary';
import type { SvgIconProps } from '@mui/material';
import type { ShellStep } from './ShellBar';

const ICONS = { home: Flag, map: Map, editor: PhotoLibrary } satisfies Record<ShellStep, unknown>;

/** The icon of a step; the same one in the bar and on the start page. */
export function StepIcon({ step, ...props }: { step: ShellStep } & SvgIconProps) {
  const Icon = ICONS[step];
  return <Icon {...props} />;
}
