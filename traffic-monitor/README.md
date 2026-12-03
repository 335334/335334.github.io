# Assignment 3.6 · CCTV Traffic Monitor

Open the [portfolio demo](https://335334.github.io/traffic-monitor/) and choose **Run CCTV demo**. The first run downloads the verified YOLO26n ONNX model and the browser runtime. For a live source, open a fixed traffic camera in another browser tab, choose **Share traffic tab** and select that tab. **Open CCTV recording** accepts a local fixed-camera video. The analysis runs in the browser.

- **Count.** Each tracked vehicle counts once when its bottom-centre point crosses gate A.
- **Heatmap.** Accumulated vehicle presence is drawn over the video, with warmer colours showing more presence.
- **Speed.** The app estimates average speed between gates A and B from the crossing timestamps and the gate distance. Enter a measured distance along the road for your own camera. The demo assumes 5 m. The resulting km/h value demonstrates the calculation and depends on that assumption. Short occlusions or missed detections can affect counts and estimates.

The submitted screenshot shows one recorded crossing and an estimated 20 km/h. The bundled recording is a 4.9-second excerpt from [Intel IoT DevKit's car-detection.mp4](https://github.com/intel-iot-devkit/sample-videos/blob/master/car-detection.mp4), shared under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The demo reuses the inference math and the [pinned YOLO26n export](https://huggingface.co/zwh20081/yolo26-onnx/tree/08680d55d85937d5b759a9926fd2b1378d413c74) from Assignment 3.2. The weights are under the [Ultralytics AGPL licence](https://www.ultralytics.com/license).
