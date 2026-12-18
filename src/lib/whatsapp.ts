/**
 * Open WhatsApp at a customer's chat with the text typed in; the shopkeeper taps Send.
 * WhatsApp's share screen first (returns to the app after Send), else the whatsapp:// / wa.me link.
 */
import { Linking } from 'react-native';

import { shareToWhatsapp } from '../../modules/phone-call';
import { waNumber, whatsappLinks } from '../domain/reminder';

/** true = WhatsApp opened; false = bad number or no WhatsApp on this phone. */
export async function openWhatsapp(phone: string, text: string): Promise<boolean> {
  const n = waNumber(phone);
  const links = whatsappLinks(phone, text);
  if (!n || !links) return false;
  if (shareToWhatsapp(n, text)) return true;
  for (const url of links) {
    try {
      await Linking.openURL(url);
      return true;
    } catch {
      // try the next one
    }
  }
  return false;
}
