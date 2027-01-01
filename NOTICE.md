# Map data and their licences

The code of this repository is under [LICENSE.md](./LICENSE.md). The apps also use data of
others, which have licences of their own.

| Data | Used for | Licence and credit |
|---|---|---|
| [OpenStreetMap](https://www.openstreetmap.org/copyright) | roads, railways, rivers and power lines a leg can follow, the list of airfields, and the border of the country in the airspace file | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/), © OpenStreetMap contributors |
| [openAIP](https://www.openaip.net) | airspace shown over the map | [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/), openAIP |
| [Mapy.com](https://mapy.com) | base map on the screen | © Seznam.cz a.s. and others; logo and link on the map |
| Esri, Mapbox | base maps on the screen and in the print | credit on the map and on the print |

## What follows from them

- **The credit goes with the course.** A leg along OpenStreetMap lines carries it, so it is on
  the map, on the printed map and in the description of the exported KML, also after the
  file is loaded again.
- **The data derived from OpenStreetMap stay under ODbL.** They are published as a release of
  this repository, with the scripts that make them in `scripts/route-network/`.
- **openAIP data are for non-commercial use.** They are shown on the screen only, never
  printed or exported, and only for planning: before a flight, AIP and NOTAM apply.
- **The Mapy.com map is never printed or exported.** The print uses another base map.
