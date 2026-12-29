// Optional camera mode. Nothing here loads until the player turns it on.
// Pose detection runs in the browser; the video is never sent or saved.
(function (root) {
  'use strict';

  const LIBRARY = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0';
  const MODEL = 'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task';
  const GAP = 45; // ms between two looks at the video

  let detector = null;
  let stream = null;
  let lastLook = 0;
  let lastFrame = -1;

  async function load() {
    if (detector) return;
    const { FilesetResolver, PoseLandmarker } = await import(`${LIBRARY}/vision_bundle.mjs`);
    const files = await FilesetResolver.forVisionTasks(`${LIBRARY}/wasm`);
    const create = (delegate) => PoseLandmarker.createFromOptions(files, {
      baseOptions: { modelAssetPath: MODEL, delegate }, runningMode: 'VIDEO', numPoses: 1,
    });
    try { detector = await create('GPU'); } catch { detector = await create('CPU'); }
  }

  async function open(video) {
    if (!navigator.mediaDevices) throw new Error('no camera');
    const opened = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } } });
    if (stream) stream.getTracks().forEach((track) => track.stop());
    stream = opened;
    video.srcObject = opened;
    await video.play();
  }

  function close(video) {
    if (stream) stream.getTracks().forEach((track) => track.stop());
    stream = null;
    video.srcObject = null;
  }

  // undefined: nothing new to look at. null: nobody in view.
  function look(video, t) {
    const now = performance.now();
    if (!detector || !stream || video.readyState < 2 || now - lastLook < GAP || video.currentTime === lastFrame) return undefined;
    lastLook = now;
    lastFrame = video.currentTime;
    const found = detector.detectForVideo(video, now);
    if (!found.landmarks.length) return null;
    return root.WorkoutPose.read(found.landmarks[0], found.worldLandmarks[0], video.videoWidth / video.videoHeight, t);
  }

  root.WorkoutCamera = { load, open, close, look };
})(globalThis);
