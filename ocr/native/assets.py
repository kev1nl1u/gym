"""
Usage: assets.py FOLDER    makes what the reader of the phone needs from the same networks as ../ocr.py: detector.onnx, body.onnx and hand.bin.

The weights of the networks are kept in 16 bits and brought back to 32 when they are loaded: half the size, the same readings.
"""
import pathlib
import sys

import numpy as np
import onnx
import rapidocr
from onnx import TensorProto, helper, numpy_helper

HERE = pathlib.Path(__file__).resolve().parent.parent


def halve(source, target):
    model = onnx.load(source)
    graph, casts = model.graph, []
    for item in list(graph.initializer):
        values = numpy_helper.to_array(item)
        if values.dtype != np.float32 or values.size < 64:
            continue
        graph.initializer.remove(item)
        graph.initializer.append(numpy_helper.from_array(values.astype(np.float16), f"{item.name}_16"))
        casts.append(helper.make_node("Cast", [f"{item.name}_16"], [item.name], to=TensorProto.FLOAT))
    nodes = casts + list(graph.node)
    del graph.node[:]
    graph.node.extend(nodes)
    del graph.value_info[:]
    onnx.checker.check_model(model)
    onnx.save(model, target)


def main():
    out = pathlib.Path(sys.argv[1])
    out.mkdir(parents=True, exist_ok=True)
    halve(pathlib.Path(rapidocr.__file__).parent / "models" / "PP-OCRv6_det_small.onnx", out / "detector.onnx")
    halve(HERE / "models" / "body.onnx", out / "body.onnx")
    data = np.load(HERE / "hand.npz")
    # As hand.py arranges them: the glyphs of the same symbol side by side.
    order = np.argsort(data["group"], kind="stable")
    group = data["group"][order]
    starts = np.flatnonzero(np.r_[True, np.diff(group) != 0])
    parts = [
        np.array([data["weights"].shape[0], len(order), len(starts)], np.int32), data["weights"][:, order].astype(np.float32), data["bias"][order].astype(np.float32),
        data["hand"].astype(np.float32), data["offset"].astype(np.float32), data["scale"].astype(np.float32), starts.astype(np.int32), group[starts].astype(np.int32),
    ]
    (out / "hand.bin").write_bytes(b"".join(p.tobytes() for p in parts))


if __name__ == "__main__":
    main()
