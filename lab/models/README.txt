movenet_multipose_lightning_1.onnx
  MoveNet MultiPose Lightning(TensorFlow Hub 由来、2021/8版)を ONNX に変換したもの。Kazuhito00/MoveNet-Python-Example(Apache-2.0)から取得。
  ライセンス: コード・変換物は Apache-2.0(MoveNet-Python-Example.LICENSE.txt)。モデル本体のGoogle公式ページでの確認と、学習データの条件は未確認(2026-11-01)。
  試験用(lab/pose-test.html)。本番には使っていない。

movenet_singlepose_lightning_4.onnx
  MoveNet SinglePose Lightning(TensorFlow Hub 由来、v4)を ONNX に変換したもの。Kazuhito00/MoveNet-Python-Example(Apache-2.0)の onnx/ から取得(2026-12-19)。
  ライセンス: 上の multipose と同じ(MoveNet-Python-Example.LICENSE.txt)。
  試し用(lab/speedometer.html?pm=single: 一度見つけた人のまわりだけを1人用で追う)。Chrome で1回30ms(複数人用の幅192は74ms)だが、道場の動画で数えた本数が 37→11本に減ったので、ふだんは使わない。
