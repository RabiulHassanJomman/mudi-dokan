/**
 * সাপ্লায়ার: call a number. With CALL_PHONE (Android asks once) the call starts at once;
 * refused, or no native module → Android's dialer opens with the number (one tap on its green
 * button).
 */
import { Linking, PermissionsAndroid, Platform } from 'react-native';

import { callDirect, canCallDirect, hasDirectCall } from '../../modules/phone-call';

const dialer = (phone: string) => Linking.openURL(`tel:${phone}`);

export async function callNumber(phone: string): Promise<void> {
  if (Platform.OS === 'android' && hasDirectCall()) {
    if (!canCallDirect()) {
      const r = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.CALL_PHONE);
      if (r !== PermissionsAndroid.RESULTS.GRANTED) return dialer(phone);
    }
    if (callDirect(phone)) return;
  }
  return dialer(phone);
}
