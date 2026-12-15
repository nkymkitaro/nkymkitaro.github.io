import torch, sys, numpy as np, onnxruntime as ort, onnx
net = torch.load(sys.argv[1], weights_only=False).eval(); out = sys.argv[2]
x = torch.rand(1, 192, 192, 3) * 255
torch.onnx.export(net, x, out, input_names=['image'], output_names=['heat'], dynamic_axes={'image': {0: 'b'}, 'heat': {0: 'b'}}, opset_version=13, dynamo=False)
m = onnx.load(out); onnx.checker.check_model(m)
a = ort.InferenceSession(out).run(None, {'image': x.numpy()})[0]; b = net(x).detach().numpy()
print('diff', abs(a - b).max(), 'ops', sorted(set(n.op_type for n in m.graph.node)), 'size', len(open(out, 'rb').read()))
