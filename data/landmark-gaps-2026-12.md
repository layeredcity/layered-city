# Landmark gaps, December 2026

A landmark shows in a city when at least two stories are pinned at one of its place names (`src/data/landmarks.json`, `src/utils/landmarks.js`).

## 1. Fixed: landmarks hidden by spelling (done December 21)

Stories had been changed to American style ("St.", "theater", "harbor") but the landmark place lists still used "St", "theatre", and "harbour". So stories didn't match, and the landmarks were hidden. Matching now ignores periods and British spellings, and 16 landmarks reappeared:

- St. Peter’s Basilica (Rome, 14 stories)
- St. Mark’s Basilica (Venice, 9)
- St. Paul’s Cathedral (London, 6)
- St. Stephen’s Cathedral (Vienna, 5)
- St. Giles’ (Edinburgh, 4)
- St. Vitus (Prague)
- St. Mary’s Basilica (Kraków)
- Nyhavn (Copenhagen)
- St. Stephen’s Green (Dublin)
- Liverpool Cathedral
- St. Luke’s (Liverpool)
- St. Peter’s, Woolton (Liverpool)
- Shakespeare’s Globe (London)
- St. Peter’s Square / Peterloo (Manchester)
- Rote Fabrik (Zurich)
- two Roman churches

## 2. Easy adds: places that already have 2+ stories but no landmark entry

These need only a landmark entry: name, description, and photo. No new stories are needed.

- Dubrovnik:
  - Stradun (6)
  - Church of St. Blaise (2)
- Nice:
  - Promenade des Anglais (5)
  - Prince’s Palace of Monaco (3)
  - Le Negresco (2)
- Edinburgh: Royal Mile (4)
- Venice: St. Mark’s Square (5). Could merge into the St. Mark’s Basilica landmark.
- Rome:
  - Via Veneto (3)
  - Jewish Ghetto (3)
  - Doria Pamphilj Gallery (2)
- Sarajevo:
  - Ferhadija Street (4)
  - Srebrenica Memorial (3)
  - Gazi Husrev-beg Mosque (2)
  - Eternal Flame (2)
- Sofia:
  - Vitosha Boulevard (3)
  - Alexander Nevsky Cathedral (2, plus 1 on the square)
  - Boyana Church (2)
- Madrid: Gran Vía (3)
- Belgrade: Skadarlija (3)
- Salzburg:
  - Mönchsberg (3)
  - Mozart Residence (2)
- Marseille: La Canebière (3)
- Budapest: Corvin Passage (3)
- Reykjavík:
  - Laugavegur (3)
  - Tjörnin (2)
- London:
  - Hampton Court (2)
  - Sir John Soane’s Museum (2)
  - Banqueting House (2)
  - Imperial War Museum (2)
- Dublin:
  - St. Patrick’s Cathedral (2)
  - Grafton Street (2)
- Vilnius:
  - Gediminas Tower (2)
  - Užupis (2)
- Kraków:
  - Ghetto Heroes Square (2)
  - Szeroka Street (2)
- Istanbul:
  - Pera Palace Hotel (2)
  - İstiklal Avenue (2)
- Naples:
  - Pompeii (2)
  - Spaccanapoli (2)
- Valletta:
  - City Gate (2)
  - Upper Barrakka Gardens (2)
  - Manoel Theatre (2)
  - Strait Street (2)
- Liverpool: Walker Art Gallery (2)
- Glasgow: Necropolis (2)
- Copenhagen: Christiania (2)
- Barcelona: Montjuïc Castle (2)
- Riga: Latvian National Opera (2)
- Oslo: Karl Johans gate (2)
- Vienna:
  - Karl-Marx-Hof (2)
  - Kahlenberg (2)

## 3. Genuine landmarks with no stories or only one

These are the places a first-time visitor would expect to find. Each needs one or two more good stories (a podcast episode, short video, book, or film) before it can become a landmark. The number after a place is how many stories it has now. A place with no number has none.

**Top priority:** famous places with no stories at all.

- Warsaw:
  - Warsaw Uprising Museum
  - POLIN Museum
- Berlin:
  - Memorial to the Murdered Jews of Europe
  - Berlin Cathedral
  - TV Tower
- Budapest:
  - Fisherman’s Bastion
  - Széchenyi Baths
  - Gellért Baths
  - St. Stephen’s Basilica
  - ruin bars
- Amsterdam:
  - Royal Palace
  - Begijnhof
  - Concertgebouw
  - Stedelijk Museum
- Athens:
  - Temple of Olympian Zeus
  - Lycabettus
- Barcelona:
  - Casa Milà (La Pedrera)
  - Hospital de Sant Pau
- Reykjavík:
  - Blue Lagoon
  - Þingvellir
  - Sun Voyager
- Tallinn:
  - Town Hall Square
  - Alexander Nevsky Cathedral
  - St. Olaf’s Church
  - Seaplane Harbour
- Riga:
  - Riga Cathedral
  - Museum of the Occupation
- Vilnius:
  - KGB Museum
  - Trakai
- Copenhagen:
  - Amalienborg
  - Round Tower
  - Louisiana Museum
- Prague:
  - Lennon Wall
  - Dancing House
  - Petřín
- Helsinki:
  - Temppeliaukio (Rock Church)
  - Uspenski Cathedral
- Marseille:
  - MuCEM
  - Calanques
- Madrid: Thyssen-Bornemisza Museum
- Vienna: Karlskirche
- Dublin: Temple Bar
- London: Abbey Road
- Belgrade: Museum of Yugoslavia
- Oslo: Nobel Peace Center
- Porto: Clérigos Tower
- Valletta:
  - Grand Master’s Palace
  - Mdina
- Belfast:
  - Crumlin Road Gaol
  - St. George’s Market
- Sofia: Rila Monastery
- Bordeaux: Base sous-marine
- Lyon: Musée des Confluences

**Next:** famous places with one story.

- Istanbul:
  - Blue Mosque
  - Basilica Cistern
  - Spice Bazaar
  - Dolmabahçe
- Barcelona:
  - Casa Batlló
  - La Boqueria
  - Barcelona Cathedral
  - Plaça Reial
- Brussels:
  - Manneken Pis
  - Cathedral
  - Royal Palace
  - Berlaymont
- Stockholm:
  - City Hall
  - Royal Palace
  - Skansen
- Paris:
  - Panthéon
  - Sainte-Chapelle
  - Catacombs
- London:
  - Tower Bridge
  - Natural History Museum
- Dublin:
  - Guinness Storehouse
  - Kilmainham Gaol
- Copenhagen:
  - Tivoli
  - Rosenborg
- Seville:
  - Plaza de España
  - Metropol Parasol
- Budapest:
  - Buda Castle
  - Memento Park
- Berlin:
  - Museum Island
  - Topography of Terror
- Amsterdam:
  - Westerkerk
  - Rembrandt House
  - Portuguese Synagogue
- Porto:
  - Livraria Lello
  - São Bento station
- Belgrade:
  - Church of Saint Sava
  - Republic Square
- Oslo:
  - Opera House
  - Holmenkollen
- Riga:
  - House of the Blackheads
  - Central Market
- Others:
  - Salzburg: Hohensalzburg
  - Venice: Peggy Guggenheim Collection
  - Athens: Panathenaic Stadium
  - Marseille: Notre-Dame de la Garde
  - Vilnius: Gate of Dawn
  - Vienna: Naschmarkt
  - Lisbon: Belém Tower

Florence had no gaps.
