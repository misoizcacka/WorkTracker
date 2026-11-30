import React, { useEffect, useRef, useState } from 'react';
import { Image as RNImage, ImageProps, View } from 'react-native';
import {
  forgetSignedUrl,
  getCachedSignedUrl,
  getSignedUrl,
  parseStorageUrl,
} from '../services/storageUrls';

/**
 * Drop-in replacement for react-native's Image.
 * Images from the private storage buckets (project photos, message images, avatars) are shown
 * through a short-lived signed URL. Every other image (local files, other sites, bundled assets)
 * is passed straight to the normal Image.
 */
export function Image(props: ImageProps) {
  const { source, onError, style } = props;
  const uri =
    source && !Array.isArray(source) && typeof source === 'object' && 'uri' in source
      ? (source as { uri?: string }).uri
      : undefined;
  const isStorage = !!uri && !!parseStorageUrl(uri);

  const [signed, setSigned] = useState<string | null>(() => (uri && isStorage ? getCachedSignedUrl(uri) : null));
  const retried = useRef(false);

  useEffect(() => {
    retried.current = false;
    if (!uri || !isStorage) {
      setSigned(null);
      return;
    }
    let cancelled = false;
    const cached = getCachedSignedUrl(uri);
    if (cached) {
      setSigned(cached);
      return;
    }
    setSigned(null);
    getSignedUrl(uri).then((url) => {
      if (!cancelled) setSigned(url);
    });
    return () => {
      cancelled = true;
    };
  }, [uri, isStorage]);

  if (!isStorage) return <RNImage {...props} />;

  // Keep the layout while the URL is being signed, and when the file is not available.
  if (!signed) return <View style={style as any} />;

  return (
    <RNImage
      {...props}
      source={{ ...(source as object), uri: signed }}
      onError={(event) => {
        // The signed URL may have expired. Sign once more, then give up.
        if (!retried.current && uri) {
          retried.current = true;
          forgetSignedUrl(uri);
          getSignedUrl(uri).then((url) => setSigned(url));
        }
        onError?.(event);
      }}
    />
  );
}

export default Image;
