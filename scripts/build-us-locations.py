"""Build the bundled location index from Census Gazetteer and population files.

Run with the national place ZIP, the county subdivision ZIP, the subcounty
population CSV, and the metro population CSV in that order.
"""
import csv
import gzip
import io
import re
import sys
import zipfile
from pathlib import Path


def gazetteer(filename):
    with zipfile.ZipFile(filename) as archive:
        text = archive.read(archive.namelist()[0]).decode('utf-8-sig')
    return csv.DictReader(io.StringIO(text), delimiter='|')


places_zip, subdivisions_zip, population_csv, metro_csv = sys.argv[1:]
place_population = {}
subdivision_population = {}
with open(population_csv, encoding='latin1', newline='') as source:
    for row in csv.DictReader(source):
        population = max(0, int(row['POPESTIMATE2025']))
        if row['PLACE'] != '00000':
            key = row['STATE'] + row['PLACE']
            place_population[key] = max(place_population.get(key, 0), population)
        if row['COUSUB'] != '00000':
            key = row['STATE'] + row['COUNTY'] + row['COUSUB']
            subdivision_population[key] = max(subdivision_population.get(key, 0), population)

common_names = {
    'Urban Honolulu CDP': 'Honolulu',
    'Louisville/Jefferson County metro government (balance)': 'Louisville',
    'Nashville-Davidson metropolitan government (balance)': 'Nashville',
    'Augusta-Richmond County consolidated government (balance)': 'Augusta',
    'Indianapolis city (balance)': 'Indianapolis',
    'Lexington-Fayette urban county government': 'Lexington',
    'Athens-Clarke County unified government (balance)': 'Athens',
    'Macon-Bibb County city': 'Macon',
}
locations = {}
for filename, population, subdivisions in [
    (places_zip, place_population, False),
    (subdivisions_zip, subdivision_population, True),
]:
    for row in gazetteer(filename):
        name, state = row['NAME'], row['USPS']
        if state == 'PR':
            continue
        if subdivisions and not (
            row['FUNCSTAT'] in ('A', 'B', 'C', 'F') and
            re.search(r' (town|township|city|village|borough)$', name, re.I)
        ):
            continue
        city = common_names.get(name) or re.sub(
            r' (city|town|township|village|borough|municipality|CDP)( \(balance\))?$', '', name, flags=re.I
        )
        key = city, state
        locations[key] = max(locations.get(key, 0), population.get(row['GEOID'], 0))

metro_population = {}
with open(metro_csv, encoding='latin1', newline='') as source:
    for row in csv.DictReader(source):
        if row['LSAD'] != 'Metropolitan Statistical Area' or ', ' not in row['NAME']:
            continue
        cities, states = row['NAME'].rsplit(', ', 1)
        components = cities.split('-')
        for end in range(len(components), 0, -1):
            match = next((('-'.join(components[:end]), state) for state in states.split('-')
                          if ('-'.join(components[:end]), state) in locations), None)
            if match:
                metro_population[match] = max(metro_population.get(match, 0), int(row['POPESTIMATE2025']))
                break

ordered = sorted(locations, key=lambda key: (-max(locations[key], metro_population.get(key, 0)), key[0].casefold(), key[1]))
contents = ''.join(f'{state}\t{city}\n' for city, state in ordered)
output = Path(__file__).resolve().parents[1] / 'lib' / 'us-locations.tsv.gz'
output.write_bytes(gzip.compress(contents.encode(), mtime=0))
print(f'Wrote {len(ordered):,} cities and towns across {len({state for _, state in ordered})} jurisdictions.')
