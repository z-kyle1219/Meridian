import { useEffect, useState } from "react";
import { fetchMediaObjectUrl } from "../../api/media";
import { IconImage } from "./Icons";

export function AuthImage({
  token,
  src,
  alt,
  className = "",
  onClick,
}: {
  token: string;
  src: string;
  alt: string;
  className?: string;
  onClick?: () => void;
}) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    setFailed(false);
    fetchMediaObjectUrl(token, src)
      .then(url => {
        if (active) setObjectUrl(url);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [token, src]);

  if (failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-mist text-subink text-xs gap-1 ${className}`}
        role="img"
        aria-label={alt}
      >
        <IconImage size={18} />
        <span>图片暂不可用</span>
      </div>
    );
  }

  if (!objectUrl) {
    return <div className={`bg-mist animate-pulse ${className}`} aria-hidden="true" />;
  }

  return (
    <img
      src={objectUrl}
      alt={alt}
      className={className}
      onClick={onClick}
      loading="lazy"
      decoding="async"
    />
  );
}
