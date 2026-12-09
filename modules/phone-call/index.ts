/**
 * সাপ্লায়ার: place a call (PhoneCallModule.kt). Missing native module (Jest, old build) →
 * hasDirectCall() false and callers use the dialer (Linking tel:).
 */
import { requireOptionalNativeModule } from 'expo';

interface Native {
  canCall(): boolean;
  call(number: string): boolean;
}

const native = requireOptionalNativeModule<Native>('PhoneCall');

export const hasDirectCall = () => native !== null;
/** CALL_PHONE already granted. */
export const canCallDirect = () => native?.canCall() ?? false;
/** true = calling now; false = not allowed (use the dialer). */
export const callDirect = (number: string): boolean => native?.call(number) ?? false;
