import { SignIn, SignUp } from '@clerk/clerk-react';

export function ClerkAuthCard({
  mode,
  borderless = false,
}: {
  mode: 'login' | 'signup';
  borderless?: boolean;
}) {
  const appearance = borderless
    ? {
        elements: {
          rootBox: 'w-full',
          cardBox: 'shadow-none w-full',
          card: 'shadow-none border-0 p-0 bg-transparent',
          header: 'hidden',
          footer: 'hidden',
        },
      }
    : {
        variables: {
          borderRadius: '0.875rem',
        },
        elements: {
          rootBox: 'w-full',
          cardBox: 'w-full shadow-md border border-border/70 rounded-2xl',
        },
      };

  return mode === 'signup' ? (
    <SignUp routing="virtual" appearance={appearance} />
  ) : (
    <SignIn routing="virtual" appearance={appearance} />
  );
}
