import { Platform } from 'react-native';

export const lightColors = {
  // Backgrounds & Surfaces
  bg: '#F5F6FA',
  surface: '#FFFFFF',
  surfaceSecondary: '#ECEEF6',
  card: '#FFFFFF',

  // Primary Royal Blue Brand
  primary: '#4F46E5',
  primaryDark: '#473BC7',
  primaryLight: '#DBD7FF',
  primarySoft: '#EFEDFF',
  soft: '#EFEDFF',

  // Secondary & Accents (Cohesive Royal Blue / Deep Slate)
  accent: '#4F46E5',
  accentSoft: '#EFEDFF',
  navy: '#0B132B',
  navySoft: '#1E293B',

  // Typography Colors
  ink: '#101426',
  inkSoft: '#334155',
  inkSecondary: '#475569',
  muted: '#576780',
  subtle: '#94A3B8',

  // Borders
  border: '#E2E6EF',
  borderStrong: '#CBD5E1',

  // Semantic Status Colors
  good: '#237445',
  goodSoft: '#DCFCE7',
  warning: '#855111',
  warningSoft: '#FEF3C7',
  danger: '#DC2626',
  dangerSoft: '#FEE2E2',

  // Utilities
  white: '#FFFFFF',
  overlay: 'rgba(15, 23, 42, 0.65)',
};

export const darkColors = {
  ...lightColors,
  bg: '#0B0F1C', surface: '#131827', card: '#131827', surfaceSecondary: '#1B2234',
  primary: '#B8ACFF', primaryDark: '#BDD0FF', primarySoft: '#282542', primaryLight: '#3F5279',
  accent: '#B8ACFF', accentSoft: '#282542', soft: '#282542',
  ink: '#F1F5F9', inkSoft: '#DBE1EA', inkSecondary: '#C0CAD8', muted: '#ABB7C9', subtle: '#93A1B5',
  border: '#30394E', borderStrong: '#536278',
  good: '#90DDB5', goodSoft: '#203D33', warning: '#F3CD81', warningSoft: '#433824',
  danger: '#FFAFAE', dangerSoft: '#452D33',
};

// Editorial, non-pastel gradients with restrained contrast
export const gradients = {
  hero: ['#0B132B', '#1E293B', '#1E3A8A'],
  primary: ['#4F46E5', '#473BC7'],
  fresh: ['#1E40AF', '#4F46E5', '#3B82F6'],
  soft: ['#F5F6FA', '#EFEDFF'],
};

export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  huge: 48,
};

// Moderate, professional radii (no oversized bubble shapes)
export const radius = {
  xs: 4,
  sm: 6,
  md: 10,
  lg: 18,
  xl: 18,
  full: 999,
};

export const type = {
  display: {
    fontFamily: 'Manrope',
    fontSize: 28,
    lineHeight: 34,
    fontWeight: '800',
    letterSpacing: -0.6,
  },
  title: {
    fontFamily: 'Manrope',
    fontSize: 25,
    lineHeight: 32,
    fontWeight: '500',
    letterSpacing: -0.4,
  },
  section: {
    fontFamily: 'Manrope',
    fontSize: 18,
    lineHeight: 24,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  headline: {
    fontFamily: 'InterStrong',
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '600',
  },
  body: {
    fontFamily: 'Inter',
    fontSize: 14,
    lineHeight: 21,
    fontWeight: '400',
  },
  bodyStrong: {
    fontFamily: 'InterStrong',
    fontSize: 14,
    lineHeight: 21,
    fontWeight: '600',
  },
  subhead: {
    fontFamily: 'Inter',
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  caption: {
    fontFamily: 'InterStrong',
    fontSize: 11,
    lineHeight: 15,
    fontWeight: '600',
    letterSpacing: 0.3,
  },
};

// Native shadow definitions avoid CSS box-shadow parsing errors in React Native.
export const shadows = {
  card: Platform.select({
    ios: {
      shadowColor: '#101426',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 8,
    },
    android: {
      elevation: 2,
    },
    default: {
      shadowColor: '#101426',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 8,
      elevation: 2,
    },
  }),
  raised: Platform.select({
    ios: {
      shadowColor: '#101426',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.08,
      shadowRadius: 14,
    },
    android: {
      elevation: 4,
    },
    default: {
      shadowColor: '#101426',
      shadowOffset: { width: 0, height: 4 },
      shadowOpacity: 0.08,
      shadowRadius: 14,
      elevation: 4,
    },
  }),
  button: Platform.select({
    ios: {
      shadowColor: '#4F46E5',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.22,
      shadowRadius: 8,
    },
    android: {
      elevation: 3,
    },
    default: {
      shadowColor: '#4F46E5',
      shadowOffset: { width: 0, height: 3 },
      shadowOpacity: 0.22,
      shadowRadius: 8,
      elevation: 3,
    },
  }),
};

export const motion = {
  fast: 120,
  base: 200,
  slow: 320,
};

export const layout = {
  screenPadding: spacing.md,
  maxContent: 760,
  touchTarget: 48,
};
