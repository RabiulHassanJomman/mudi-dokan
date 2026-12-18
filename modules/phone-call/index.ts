/**
 * সাপ্লায়ার: place a call (PhoneCallModule.kt). Missing native module (Jest, old build) →
 * hasDirectCall() false and callers use the dialer (Linking tel:).
 */
import { requireOptionalNativeModule } from 'expo';

interface Native {
  canCall(): boolean;
  call(number: string): boolean;
  whatsapp(number: string, text: string): boolean;
}

const native = requireOptionalNativeModule<Native>('PhoneCall');

export const hasDirectCall = () => native !== null;
/** CALL_PHONE already granted. */
export const canCallDirect = () => native?.canCall() ?? false;
/** true = calling now; false = not allowed (use the dialer). */
export const callDirect = (number: string): boolean => native?.call(number) ?? false;
/**
 * বাকির মেসেজ: WhatsApp's share screen in this chat (number with 880, no +), text typed in;
 * WhatsApp returns to the app after Send. false = no WhatsApp or no native module.
 */
export const shareToWhatsapp = (number: string, text: string): boolean => native?.whatsapp(number, text) ?? false;
