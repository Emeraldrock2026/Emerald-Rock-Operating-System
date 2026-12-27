# Third-party software used by the PlanSure native reader

The reader service is not part of the Emerald Rock OS web application bundle. It installs these packages unmodified from PyPI at the
pinned versions in `requirements.lock`; nothing is patched or statically combined with Emerald Rock code.

| Package | Version | Licence | Source |
| --- | --- | --- | --- |
| MPXJ (Python package `mpxj`, bundles `mpxj.jar` and the jars below) | 16.10.0 | GNU Lesser General Public License v2.1 or later | https://github.com/joniles/mpxj |
| JPype1 | 1.8.1 | Apache License 2.0 | https://github.com/jpype-project/jpype |
| packaging | 26.4 | Apache License 2.0 or BSD 2-Clause | https://github.com/pypa/packaging |
| Eclipse Temurin JRE (container only) | 21 | GPL v2 with Classpath Exception | https://adoptium.net |

Jars shipped inside the `mpxj` package and used when reading `.pp` and `.mpp` files, with the licences MPXJ lists in its `legal/` folder
and each project's own notice: Apache POI 5.5.1, Apache Commons (codec, collections4, io, lang3, logging, math3), Log4j API 2.24.3,
SparseBitSet 1.3 (Apache 2.0); sqlite-jdbc 3.51.2.0 (Apache 2.0, includes SQLite, public domain); rtfparserkit 1.16.0 (Apache 2.0);
Jackcess 4.0.10 (Apache 2.0); jsoup 1.23.1 (MIT); JGoodies Binding 2.13.0 and Common 1.8.1 (BSD 3-Clause);
Jakarta XML Binding API 3.0.1 and Activation 2.0.1, JAXB runtime 3.0.2, istack-commons 4.0.1, txw2 3.0.2 (Eclipse Distribution License 1.0);
Jackson 2.22 (Apache 2.0). JUnit 5.14.4, opentest4j and apiguardian are bundled by the package but not used by the reader.

LGPL obligations: MPXJ is used as a separate, replaceable library. Anyone given the container image must also be given this notice, the
LGPL text (shipped in the package's `dist-info/licenses/LICENSE`) and the means to swap the library, which `pip install mpxj==<version>` provides.
The image is for Emerald Rock's own use and is not distributed.

Why 16.10.0: it includes the Asta SQLite fix released in 16.5.0 (MPXJ issue 913), was published on 05/10/2026, and is the version every
check in `tests/run.py` was run against. 16.12.2 (16/12/2026) reads the Asta sample identically but was eleven days old when this was pinned.
