import { ref } from "vue";

const MIN_EDGE = 64;

export function useImageFallback() {
  const rejected = ref<string[]>([]);

  function usable(src: string | null | undefined): string {
    return src && !rejected.value.includes(src) ? src : "";
  }

  function reject(src: string | null | undefined) {
    if (src && !rejected.value.includes(src)) rejected.value = [...rejected.value, src];
  }

  function onError(src: string | null | undefined) {
    reject(src);
  }

  function onLoad(event: Event, src: string | null | undefined) {
    const image = event.target as HTMLImageElement | null;
    if (!image || image.naturalWidth < MIN_EDGE || image.naturalHeight < MIN_EDGE) reject(src);
  }

  return { usable, onError, onLoad };
}