import { useMediaQuery } from '@mui/material'

/** Whether the user works with a finger: there is no precise pointer. Texts then say "tap", and keys are not mentioned. */
export const useIsTouch = (): boolean => useMediaQuery('(pointer: coarse)', { noSsr: true })
