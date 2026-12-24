/**
 * How a made clip is written: H.264 a browser can seek, in the colours it was drawn
 * in. HD video is read as BT.709; left to itself ffmpeg writes pictures as BT.601,
 * and brand colours shift wherever the clip meets the page.
 */
export const encodeArgs = ({ filters = [], width, height, seconds, fps }) => [
  "-vf", [...filters, `scale=${width}:${height}:flags=lanczos:out_color_matrix=bt709:out_range=tv`, "format=yuv420p", "setparams=range=tv:colorspace=bt709:color_primaries=bt709:color_trc=bt709"].join(","),
  "-t", seconds.toFixed(3), "-c:v", "libx264", "-preset", "fast", "-crf", "17",
  "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
  "-g", String(fps), "-keyint_min", String(fps), "-sc_threshold", "0", "-movflags", "+faststart",
];
