import * as React from 'react';
import { AccessibilityInfo, Platform } from 'react-native';

const reduceMotionQuery = '(prefers-reduced-motion: reduce)';

/**
 * True when the user has asked the OS to reduce motion. Mirrors the web's
 * `prefers-reduced-motion` handling: authored moments (the meridian draw,
 * settle-in) render in their resting state instead of animating.
 */
export function useReduceMotion(): boolean {
  const [reduce, setReduce] = React.useState(false);

  React.useEffect(() => {
    let mounted = true;

    if (Platform.OS === 'web') {
      if (typeof window === 'undefined' || !window.matchMedia) return;
      const media = window.matchMedia(reduceMotionQuery);
      const update = () => {
        if (mounted) setReduce(media.matches);
      };
      update();
      media.addEventListener?.('change', update);
      return () => {
        mounted = false;
        media.removeEventListener?.('change', update);
      };
    }

    void AccessibilityInfo.isReduceMotionEnabled().then((enabled) => {
      if (mounted) setReduce(enabled);
    });
    const subscription = AccessibilityInfo.addEventListener(
      'reduceMotionChanged',
      (enabled) => {
        if (mounted) setReduce(enabled);
      },
    );
    return () => {
      mounted = false;
      subscription.remove();
    };
  }, []);

  return reduce;
}
