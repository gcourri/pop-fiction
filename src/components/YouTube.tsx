/** Vidéo YouTube intégrée ; « src » vient de youtubeEmbed(). */
export default function YouTube({ src, title, autoplay = false }: { src: string; title: string; autoplay?: boolean }) {
  return (
    <div className="aspect-video overflow-hidden rounded-xl bg-black">
      <iframe
        src={autoplay ? `${src}${src.includes('?') ? '&' : '?'}autoplay=1` : src}
        title={title}
        className="h-full w-full"
        loading="lazy"
        allow={`${autoplay ? 'autoplay; ' : ''}accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen`}
        allowFullScreen
      />
    </div>
  )
}
