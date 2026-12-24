#!/bin/bash
# licences.sh OPENCV ORT: the licences of everything that is inside the app for the phone, one after the other. Called by build.sh.
set -euo pipefail
here=$(dirname "$(readlink -f "$0")")
title() { printf '\n\n%s\n%s\n\n' "$1" "$(printf '%s' "$1" | sed 's/./=/g')"; }
echo "Licences of the components of Palestra"
title "OpenCV; Apache License 2.0, also for KleidiCV, PP-OCRv6 (PaddlePaddle), htm, Kotlin and AndroidX"; cat "$1/LICENSE"
title "Carotene and the parts of OpenCV under the BSD licence"; sed -n '/License Agreement/,/\*\//p' "$1/hal/carotene/src/common.hpp" | sed 's/^ \*\/\{0,1\} \{0,1\}//'
for part in libjpeg-turbo/LICENSE.md libpng/LICENSE libwebp/COPYING zlib/LICENSE; do title "${part%/*}"; cat "$1/3rdparty/$part"; done
title "Preact"; cat "$here/notices/preact.txt"
title "Phosphor Icons"; cat "$here/notices/phosphor-icons.txt"
title "Sofia Sans Semi Condensed"; cat "$here/notices/sofia-sans.txt"
title "ONNX Runtime"; cat "$2/LICENSE"
title "Components of ONNX Runtime"; cat "$2/ThirdPartyNotices.txt"
