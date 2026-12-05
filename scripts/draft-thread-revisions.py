# Builds data/drafts/threads.json: the revised older threads, held back until
# the December 17 audio run. Run: python3 scripts/draft-thread-revisions.py
# Reads src/data/threads.json and never writes to it.
import json, copy

SRC = 'src/data/threads.json'
OUT = 'data/drafts/threads.json'
threads = json.load(open(SRC))
T = {t['slug']: t for t in threads}
changes = []  # (slug, kind, label) for the review doc


def ch(city, when, heading, short, image, stories, text, items, lead=None, shortPlace=None):
    c = {'city': city, 'when': when, 'heading': heading, 'short': short}
    if shortPlace:
        c['shortPlace'] = shortPlace
    c['image'] = image
    c['stories'] = stories
    c['text'] = text
    c['mediaNote'] = ({'lead': lead, 'items': items} if lead else {'items': items})
    assert len(items) == len(stories), (heading, len(items), len(stories))
    assert (lead is None) == (len(stories) == 1), heading
    return c


def find(slug, heading):
    for i, c in enumerate(T[slug]['chapters']):
        if c['heading'] == heading:
            return i
    raise KeyError((slug, heading))


def insert(slug, before_heading, chapter, note):
    i = find(slug, before_heading) if before_heading else len(T[slug]['chapters'])
    T[slug]['chapters'].insert(i, chapter)
    changes.append((slug, 'new', chapter['heading'], note))


def edit(slug, at, note, **kw):
    c = T[slug]['chapters'][find(slug, at)]
    c.update(kw)
    changes.append((slug, 'edit', kw.get('heading', at), note))


def replace_start(slug, heading, old, new, note):
    c = T[slug]['chapters'][find(slug, heading)]
    assert c['text'].startswith(old), (slug, heading)
    c['text'] = new + c['text'][len(old):]
    changes.append((slug, 'edit', heading, note))


def drop(slug, heading, note):
    i = find(slug, heading)
    T[slug]['chapters'].pop(i)
    changes.append((slug, 'drop', heading, note))


def intro(slug, i, text, note='Intro updated'):
    T[slug]['intro'][i] = text
    changes.append((slug, 'intro', '', note))


# ---------------------------------------------------------------- Mozart
intro('mozart', 1, 'This thread follows him from his birthplace in Salzburg to a palace in Vienna, where he played as a small boy, and through the opera houses of Milan, Munich, and Prague to the Vienna apartment where he wrote The Marriage of Figaro. It ends in Seville, a city he never saw, but where two of his operas are set.')
insert('mozart', 'Playing for the empress', ch(
    'Salzburg', '1756–1762', 'A family of musicians', 'Salzburg',
    "Salzburg - Hagenauerplatz - Mozart's Geburtshaus (cropped).jpg",
    ['7G3Afg75EgHQa6s9rC2N7x', '1P4TYrk1xJAu3jxcO11Pmx'],
    'Mozart was born on January 27, 1756, in a third-floor apartment on Getreidegasse, a narrow shopping street in Salzburg. Salzburg was then a small city in the Alps, ruled by its archbishop, who was also its prince. Mozart’s father, Leopold, was a violinist in the archbishop’s orchestra and the author of a well-known book on playing the violin. He taught both his children at home. His daughter, Maria Anna, called Nannerl, was a fine keyboard player by the age of eight. Her younger brother was picking out chords at three and writing short pieces at five. Leopold decided that the world should hear them both. The house on Getreidegasse is now a museum, and so is the family’s later home, across the river on Makartplatz.',
    ['A podcast episode tells the story of Nannerl, the other child prodigy, who stayed home in Salzburg while her brother became famous.',
     'And Jan Swafford’s biography, Mozart: The Reign of Love, spends its early chapters with the family in Salzburg.'],
    lead='Here are two ways to meet the family.'),
    'New first chapter, using four Salzburg stories already in Contentful (two here, one moved to Munich).')
edit('mozart', 'Playing for the empress', 'Opening trimmed, since Salzburg now has its own chapter.',
     text='In 1762 Leopold took the children to Vienna, the capital of the Habsburg empire. At Schönbrunn, the imperial family’s summer palace on the edge of the city, six-year-old Wolfgang and Nannerl played for Empress Maria Theresa. A family story says the boy slipped on the polished floor and was helped up by one of the young archduchesses, Marie Antoinette. He thanked her and said he would marry her. Leopold spent much of the next ten years taking the children on tour, from London to Naples.')
edit('mozart', 'Idomeneo', 'Adds the Katie Mahan video from the Salzburg Residenz about Mozart and the archbishop. Text unchanged.',
     stories=['5wciXTNBXjBinutQheFN55', '4BtLNlAMuFmSi4570wXkCr'],
     mediaNote={'lead': 'Here are two ways into the opera, and the quarrel that followed.',
                'items': ['A recording of the overture is a good way to hear how it opens.',
                          'And in a short video filmed in the Salzburg Residenz, the pianist Katie Mahan tells the story of Mozart and the archbishop he worked for.']})

# ---------------------------------------------------------------- Caravaggio
edit('caravaggio', 'On the run', 'Moved to Valletta, with the two Co-Cathedral stories. It had no stories before.',
     city='Valletta', heading='A knight of Malta', short='Malta', when='1607–1610',
     stories=['4u6oghDyue2UXi0xrLeVBP', '3kUMHAmYT5JednNxbiLP3R'],
     mediaNote={'lead': 'Here are two ways into the year he spent on Malta.',
                'items': ['A podcast episode looks at The Beheading of Saint John the Baptist, the largest painting he ever made, and the only one he signed.',
                          'And a film from the Co-Cathedral itself shows both of the paintings he left in the knights’ church.']})
T['caravaggio']['chapters'][find('caravaggio', 'A knight of Malta')].pop('shortPlace', None)

# ---------------------------------------------------------------- Film cities
F = T['film']
F['dates'] = '1895–2007'
intro('film', 0, 'Cinema began in Lyon in 1895, with a short film of workers leaving a factory. Fifty years later, after the Second World War, European filmmakers took their cameras out of the studios and into the streets. Wave after wave followed, each in a different city, each reacting against the films that came before.')
intro('film', 1, 'This thread follows those movements from Lyon to Bucharest, with a film or two to watch at every stop.')
insert('film', 'Neorealism', ch(
    'Lyon', '1895', 'The first film', 'The first film',
    'Hangar du Premier-Film (Lyon) décembre 2023.JPG',
    ['7Teipu7zUeZQPFH7TBPpv', '49QBvG9mkxrmY8igS7aMXk', '72RbNqo2P4oXpkMJEoq7Zy'],
    'The story begins in Lyon, a large city on the Rhône in southeast France. Antoine Lumière ran a factory there that made photographic plates, and his sons, Auguste and Louis, worked in the business. In 1894 they set out to build a machine for moving pictures. Their Cinématographe was a camera, a printer, and a projector in one, and it was light enough to carry. In March 1895 they filmed the workers streaming out of the factory gates for their lunch break. The film lasts 46 seconds. That December, they showed it with nine others to a paying audience in the basement of a Paris café, and cinema as a public show was born. The shed where they shot it still stands, and the family villa next to it is now the Institut Lumière, a film museum.',
    ['The first film itself takes less than a minute to watch.',
     'A podcast episode tells the story of the two brothers and their father’s factory.',
     'And Lumière!, a feature-length selection of more than a hundred of their short films, shows how quickly they learned to frame a shot.'],
    lead='Here are three ways to see where it started.'),
    'New first chapter.')
replace_start('film', 'Neorealism', 'In 1937, Mussolini opened',
              'Within forty years, film had become an industry, and dictators knew its power. In 1937, Mussolini opened',
              'One sentence added at the start to link back to Lyon.')
insert('film', 'The Czech New Wave', ch(
    'Nice', '1946–1973', 'The festival and the studio', 'Cannes',
    'Entrée des studios de la Victorine (septembre 2023).jpg',
    ['6lqgdiaNbo4GGp0AYOhRs0', '11rwKfJhh0tTLsesizpjz4', '2Dy0uMpRpNMqaKX7G25ct8'],
    'Truffaut’s prize came from the Cannes Film Festival, on the Riviera. The festival had been planned for September 1939, as a free alternative to the festival in Venice, which Mussolini’s government controlled. The war canceled it before it could begin, and it finally opened in 1946. By the 1950s it was where stars, critics, and producers met every spring, and a prize there could make a career. Along the coast in Nice, the Victorine studios had been making films since the 1920s. During the German occupation, Marcel Carné filmed most of Children of Paradise there, a long romance set in the theaters of 1820s Paris. In 1972 Truffaut came to the Victorine to make Day for Night, a film about the making of a film, set in the studio itself. It won the Oscar for best foreign language film.',
    ['A short podcast episode tells how the festival was canceled by the war and opened at last in 1946.',
     'Children of Paradise, often named the greatest French film, was made at the Victorine while France was occupied.',
     'And Day for Night is Truffaut’s affectionate film about a film crew at work in the same studio.'],
    lead='Here are three ways into the Riviera’s film history.', shortPlace='Cannes and Nice'),
    'New chapter after Paris, whose text ends with Truffaut’s prize at Cannes.')
drop('film', 'Wings of Desire', 'Dropped to keep the thread at ten chapters. It had one story. Easy to restore if you would rather drop a different chapter.')

# ---------------------------------------------------------------- Wine
intro('wine', 1, 'This thread follows wine from the Greek settlers who planted the first vines in France to a community vineyard on the edge of London. Along the way it stops at the wine port of Bordeaux, a sherry town in Spain, the port lodges of Porto, a wine tavern in Vienna, and a blind tasting in Paris that changed the business.')
insert('wine', 'Sherry goes around the world', ch(
    'Bordeaux', '1152–1855', 'Claret', 'Claret',
    "Place de la Bourse et le miroir d'eau - Bordeaux 01.jpg",
    ['3Pd6gZbibH6sCKa2fT9VZK', '39oBOJtmprULPyjCALLb8f', 'O5uQsZWL7zBRMCm1qmZGC'],
    'In the Middle Ages, the greatest wine port in Europe was Bordeaux, on the river Garonne in southwest France. In 1152 Eleanor, the heiress of Aquitaine, married Henry, who became king of England two years later. Bordeaux was ruled from England for the next three hundred years. Every autumn, fleets carried its light red wine north, and the English called it claret. In the 1600s, Dutch engineers drained the marshes of the Médoc, a strip of land north of the city, and its gravelly soil turned out to suit vines. Rich estates, called châteaux, grew up there. In 1855 the city’s wine brokers ranked the best of them for the world’s fair in Paris, mostly by price, and the ranking is still in use.',
    ['A podcast episode about Edward, the Black Prince, shows Bordeaux when it was an English city.',
     'Another tells how Dutch merchants drained the Médoc.',
     'And in a short episode, the wine writer Jane Anson explains the ranking of 1855, and why it has barely changed.'],
    lead='Here are three ways to dig into Bordeaux’s wine history.'),
    'New chapter.')
edit('wine', 'The English and port', 'Moved from London to Porto, with the two Porto podcasts in place of the London restaurant episode.',
     city='Porto',
     stories=['cntyb9l2gNPXW47Vp1F2p', '6GcSgeOMLPFXvjWnZ4Eed0'],
     text='The English never made much wine, but they shaped how it was made elsewhere. When wars with France cut off their claret, English merchants turned to Portugal. A treaty in 1703 lowered the tax on Portuguese wine, and English and Scottish firms set up in Porto, at the mouth of the Douro river. To keep the wine sound on the voyage north, they added brandy to it, and port was born. Barrels came down the river from the steep vineyards inland and were aged in lodges in Vila Nova de Gaia, across the water from the city. Several of the big port houses still have British names. Their shippers still meet in the Factory House, a granite club finished around 1790.',
     mediaNote={'lead': 'Two podcast episodes tell the story well.',
                'items': ['Intoxicating History, a show about the history of drink, follows port from medieval trade to the merchants who added brandy.',
                          'And the historians Tom Holland and Dominic Sandbrook spend part of a holiday episode on port and the British trade behind it.']})

# ---------------------------------------------------------------- 1913
intro('1913', 1, 'This thread visits nine cities through that year and the summer that followed. Most of the people in it had no idea what was coming.')
c = T['1913']['chapters'][find('1913', 'Street scenes')]
tail = ' In June 1914, the heir to the Austro-Hungarian throne was shot dead in Sarajevo. Within weeks, Europe was at war.'
assert c['text'].endswith(tail)
c['text'] = c['text'][:-len(tail)]
changes.append(('1913', 'edit', 'Street scenes', 'Last two sentences removed, since Sarajevo now has its own chapter.'))
insert('1913', None, ch(
    'Sarajevo', 'June 28, 1914', 'The shot', 'Sarajevo',
    'Latin Bridge 2023.jpg',
    ['38mUqbph1vOViD8fTjrZjX', '2OTqoUunTZnGjdX3Yl13P1', '4eQssUBXZ3W8j8bQJNeBmf'],
    'The peace ended the next summer, in Sarajevo. Bosnia had been under Austro-Hungarian rule since 1878, and many young Bosnian Serbs wanted it joined to Serbia instead. On June 28, 1914, Archduke Franz Ferdinand, the heir to the throne, came to the city with his wife, Sophie. Six young conspirators waited along the riverside road. One threw a bomb, which bounced off the archduke’s car. Later that morning, his driver took a wrong turn and stopped to reverse near the Latin Bridge. Gavrilo Princip, a nineteen-year-old Bosnian Serb, stepped forward and shot them both. Within weeks, most of Europe was at war. The corner where it happened is now a small museum.',
    ['A short video from The Great War follows the conspirators along the river, minute by minute.',
     'A podcast episode with Dan Snow tells the story from the corner where it happened.',
     'And The Sleepwalkers, by the historian Christopher Clark, asks how a murder in Sarajevo became a world war.'],
    lead='Here are three ways into the morning that started a war.'),
    'New last chapter.')

# ---------------------------------------------------------------- Plague
insert('plague', 'Quarantine', ch(
    'Dubrovnik', '1377', 'The first quarantine', 'The first quarantine',
    'Lazareti, Hafen, Kaše.JPG',
    ['GhtksIE6oSd12qctwtsl6'],
    'After the Black Death, plague returned every few years, and one small city tried something new. Dubrovnik, then called Ragusa, was a self-governing city of merchants and sea captains on the coast of what is now Croatia. In July 1377, its council ruled that anyone arriving from a plague area had to wait thirty days outside the city before coming in. It is the first known law of its kind. In the 1640s the city finished the Lazareti, a row of long stone halls outside its eastern gate, where travelers and cargo sat out the wait. The halls still stand, and they are now used for concerts and workshops.',
    ['To hear how the idea spread from Dubrovnik to the rest of the world, there is a podcast episode with a maritime historian on the history of quarantine.']),
    'New chapter, before Venice.')
replace_start('plague', 'Quarantine', 'Plague kept coming back, and Venice, a trading city full of ships from the east, worked out how to defend itself.',
              'Venice, a much larger trading city full of ships from the east, took the idea further.',
              'First sentence changed to link back to Dubrovnik.')

# ---------------------------------------------------------------- Ottoman frontier
insert('ottomans', 'Lepanto', ch(
    'Valletta', '1565', 'The Great Siege', 'Malta, 1565',
    'Malta - Valletta - St. Elmo Place - Fort St. Elmo 01.jpg',
    ['1ObVL2LC81uirKEx8Rtt1w', '7Lh1KFHH0FmXURJhlM9Nkf', '4oP5EGlL0MEJRh1eU8dN2g'],
    'Suleiman also wanted control of the Mediterranean. In his way stood Malta, a small island south of Sicily, held by the Knights of St. John, a military order of noblemen whose galleys raided Ottoman shipping. In May 1565 an Ottoman fleet landed an army of perhaps 30,000 men. The knights had about 500 of their own, with several thousand Maltese and Spanish soldiers. The first target was Fort St. Elmo, a small star-shaped fort at the tip of a peninsula. It held out for a month, and almost all of its defenders died. The main forts across the harbor held through the summer, and in September the Ottomans sailed away. The knights then built a new fortified city on the peninsula and named it Valletta, after their grand master.',
    ['A BBC discussion with historians tells the story of the summer of 1565.',
     'An animated video shows the month-long fight for Fort St. Elmo.',
     'And Dan Snow tours the forts around the Grand Harbour where the knights held out.'],
    lead='Here are three ways into the siege.'),
    'New chapter, between Ottoman Buda and Lepanto.')

# ---------------------------------------------------------------- Habsburgs
T['habsburgs']['dates'] = '1477–1918'
intro('habsburgs', 1, 'This thread follows the family from Bruges to Budapest, and through to its end in 1918.')
insert('habsburgs', 'Charles V', ch(
    'Bruges', '1477–1488', 'A Burgundian marriage', 'Mary and Maximilian',
    '00 Marie de Bourgogne JPG1.jpg',
    ['4ZON7MpeQCvWd6SGEikUXb', 'dfprUIVB0DfyzHyOu9Zrw'],
    'The Habsburgs began as minor lords in what is now Switzerland, and their luck changed with a wedding. In the 1400s the dukes of Burgundy ruled the Low Countries, the rich lands that are now Belgium and the Netherlands, and they often held court in Bruges. In 1477 the last duke was killed in battle, and his only child, Mary, married Maximilian of Habsburg, the son of the emperor. Five years later Mary died after a fall from her horse, and Maximilian ruled for their young son. The people of Bruges did not want him. In 1488 they seized him and held him prisoner for months in a house on the Markt, the main square. He never forgave the city. Mary is buried in Bruges, in the Church of Our Lady.',
    ['A podcast episode tells how the city locked up its future emperor.',
     'And The Burgundians, by the Belgian writer Bart Van Loo, is a lively history of the dukes who ruled the Low Countries.'],
    lead='Here are two ways into Burgundian Bruges.'),
    'New first chapter.')
replace_start('habsburgs', 'Charles V',
              'The Habsburgs began as minor lords in what is now Switzerland, but by the 1500s a series of marriages had brought them an astonishing inheritance.',
              'Mary and Maximilian’s son, Philip, married Joanna, the heiress of Spain, and their son inherited from every side.',
              'First sentence changed to link back to Bruges.')

# ---------------------------------------------------------------- Michelangelo
insert('michelangelo', 'The tomb', ch(
    'Bruges', '1504–1506', 'A Madonna for Bruges', 'Bruges Madonna',
    'Madonna Michelangelo Bruges - JPG2.jpg',
    ['2UFadvr8ckncZV6uamDvmF', '7hZntNpeCWyP51KzYinkb7', 'uXKaM7L83BAQBV0vX4Yk1'],
    'While he worked on David, Michelangelo also carved a smaller statue for a buyer far from Italy. The Mouscron brothers, cloth merchants from Bruges, in Flanders, bought a marble Madonna and Child from him, and it reached Bruges in 1506. Their family gave it to the Church of Our Lady. Mary sits with a serious face, and the boy Jesus seems about to step down from her lap. It was the only sculpture of his to leave Italy in his lifetime. In 1944, retreating German soldiers carried it off. The Monuments Men, Allied officers who traced looted art, found it in a salt mine in Austria, and it came back to the church after the war.',
    ['A podcast episode on art history explains why a Bruges merchant wanted a Michelangelo.',
     'A short Smarthistory video looks closely at the Madonna and Child.',
     'And The Monuments Men, a film by George Clooney, includes the hunt for the statue.'],
    lead='Here are three ways into the statue’s story.'),
    'New chapter, after David.')

# ---------------------------------------------------------------- Napoleon
insert('napoleon', 'The picture of power', ch(
    'Valletta', '1798', 'Malta on the way to Egypt', 'Malta',
    'Palazzo Parisio Valletta City 15.jpg',
    ['2EaP49RKoJP0hncvglKRwK'],
    'His next plan was to strike at Britain’s trade with India by taking Egypt. On the way, in June 1798, his fleet stopped at Malta, which the Knights of St. John had ruled for more than two centuries. The order was old and divided, and many of its knights were French. Valletta surrendered within days. Napoleon stayed for six days in Palazzo Parisio, a mansion on Merchants Street, and issued dozens of decrees, ending the knights’ rule and abolishing noble titles. He sailed on to Egypt, leaving a garrison behind. Within months the Maltese rose against the French, and with British help they starved the garrison out in 1800. Malta stayed British until 1964.',
    ['To hear what his six days did to the island, there is a podcast episode with a curator from Malta’s maritime museum on 1798 and the revolt that followed.']),
    'New chapter, between Venice and Paris.')
insert('napoleon', 'The Congress of Vienna', ch(
    'Vilnius', '1812', 'The retreat from Russia', 'Retreat from Russia',
    "Jerzy Kossak Napoleon's Retreat from Moscow.jpg",
    ['5sOoLdlXbnOeaXmBIzRsY3'],
    'While the Spanish war dragged on, he turned east. In June 1812 he invaded Russia with more than 400,000 men, and within days he entered Vilnius, a city of the Russian empire that had once been the capital of Lithuania. He stayed for more than two weeks. That autumn he reached Moscow, but the Russians would not make peace, and he had to turn back as winter came. In December the remains of his army staggered back into Vilnius, starving and frozen. Tens of thousands died in the city. In 2001, builders in a northern district found a mass grave holding the bodies of more than 3,000 of his soldiers.',
    ['For the whole disaster, there is a BBC discussion of the winter of 1812, when his Grand Army fell apart on the road home.']),
    'New chapter, between Madrid and Vienna.')
replace_start('napoleon', 'The Congress of Vienna',
              'The Spanish war drained his armies, and in 1812 he lost most of what was left in Russia.',
              'After Russia, his enemies closed in.',
              'First sentence changed, since Russia now has its own chapter.')

# ---------------------------------------------------------------- Resistance
insert('resistance', 'Liberation', ch(
    'Lyon', '1942–1944', 'The capital of the Resistance', 'Lyon',
    'Maison du docteur Dugoujon à Caluire&Cuire.jpg',
    ['10tlYyR45K9gYD4EZJxUUZ', '66X2eyQyGPRnJkxkDK9nzI', '3ZO3KWHZRRiF2sthvZOBmW'],
    'In France, the heart of the resistance was Lyon, a large city on the Rhône whose covered passageways made it easy to disappear. Jean Moulin, a former senior official, was sent from London by General Charles de Gaulle, the leader of the Free French, to unite the rival resistance groups. By May 1943 he had brought them together in a single council. A month later, on June 21, the Gestapo raided a meeting at a doctor’s house in Caluire, just north of the city, and arrested him. He was tortured under the orders of Klaus Barbie, the head of the Gestapo in Lyon, and he died on a train to Germany. After the war Barbie escaped to Bolivia. He was brought back and tried in Lyon in 1987, and he was sentenced to life in prison.',
    ['A WW2 podcast asks who betrayed Jean Moulin at Caluire.',
     'In another podcast episode, the historian Richard J. Golsan tells the story of Barbie and his trial.',
     'And Army of Shadows, by Jean-Pierre Melville, is a bleak film about a resistance cell, made by a director who had been in the Resistance himself.'],
    lead='Here are three ways into the Resistance in Lyon.'),
    'New chapter, before the Liberation of Paris.')

# ---------------------------------------------------------------- Jewish quarters
intro('jewish-quarters', 1, 'This thread goes roughly in the order the communities were founded, from Rome to Vienna. It includes the Holocaust, but it starts long before it, and in some cities it does not end with it.')
insert('jewish-quarters', 'The largest community in Europe', ch(
    'Vilnius', 'Since the 1500s', 'The Jerusalem of Lithuania', 'Vilnius',
    'Gaon of Vilna monument, Vilnius.JPG',
    ['1GGfMt8Q62l13H6Ixt0Zo1', '5JbS1YAlWUrLtYryr2fwz4', '3FcRiyYsfBJdLGNVQOS9Cj'],
    'Further east, Vilnius, then called Vilna, was the capital of the Grand Duchy of Lithuania, and Jews had lived there since at least the 1500s. In the 1700s it became a center of learning, thanks largely to one scholar, Rabbi Elijah ben Solomon, known as the Vilna Gaon, the genius of Vilna. The city came to be called the Jerusalem of Lithuania. By 1900 it had more than a hundred synagogues and prayer houses, and Yiddish newspapers and theaters. In 1925 scholars founded YIVO there, an institute for the study of Jewish life. In 1941 the Germans sealed the Jews into two ghettos in the old quarter. A group of poets, forced to sort Jewish books for destruction, smuggled thousands of them into hiding instead. Almost all of the city’s Jews were murdered.',
    ['A podcast episode tells the life of the Vilna Gaon, the scholar who made the city famous.',
     'Another, from Yad Vashem, tells how two poets saved books under the noses of the Nazis.',
     'And in a short video, survivors describe daily life in the ghetto.'],
    lead='Here are three ways into Jewish Vilna.'),
    'New chapter, after Kraków.')
drop('jewish-quarters', 'Across the Sound', 'Dropped to stay at ten chapters. The Copenhagen rescue is now told in the Wartime rescuers thread.')

# ---------------------------------------------------------------- Cities under bombs
insert('bombed-cities', 'Naples', ch(
    'Valletta', '1940–1942', 'The siege of Malta', 'Malta',
    'BombDamageMalta.jpg',
    ['nl06uIxpEkrsob632Jg4J', 'hTMXMM3kG8mY8VZYlVWLD', '6hpeVXxzOWFSgSm42C3SFB'],
    'No place was bombed harder than Malta. The island was a British base in the middle of the Mediterranean, and planes and submarines from it attacked the ships supplying the German and Italian armies in North Africa. Italian bombers began raiding it in June 1940, the day after Italy entered the war, and German planes joined them the next year. In the spring of 1942, more bombs fell on Malta in two months than on London during the whole of the Blitz. People lived in shelters cut into the rock, and food ran so short that the island came close to surrender. In April 1942, King George VI awarded the whole island the George Cross, which is still on the Maltese flag. Relief came in August, when a convoy fought its way through, with the crippled tanker Ohio lashed between two destroyers.',
    ['Dan Snow tells the story of the island that would not be starved.',
     'Two historians on a WW2 podcast follow the August convoy that saved it.',
     'And a short video tells how the tanker Ohio reached the harbor, torpedoed and bombed but still afloat.'],
    lead='Here are three ways into the siege of Malta.'),
    'New chapter, between Belfast and Naples.')

# ---------------------------------------------------------------- Queens
T['queens']['dates'] = '1137–1898'
intro('queens', 1, 'This thread visits ten of them, from a duchess of Aquitaine in the 1100s to an empress of Austria at the end of the 1800s. Each stop is the room, church, or square where her reign turned, and several of them ended badly.')
insert('queens', 'Joanna I', ch(
    'Bordeaux', '1137–1204', 'Eleanor of Aquitaine', 'Eleanor',
    None,
    ['3pJyFdKhf1Sxjy7XSpPyyJ', '1KulULfQA14CBUdJJ9v52L'],
    'Eleanor was the heiress of Aquitaine, a great duchy in southwest France, whose capital was Bordeaux. In 1137, at about thirteen, she married the heir to the French throne in Bordeaux’s cathedral, and within weeks she was queen of France. She went with her husband, Louis VII, on crusade to the Holy Land, and they quarreled. In 1152 the marriage was annulled. Eight weeks later she married Henry, the young count of Anjou, who became King Henry II of England two years later. Her lands went with her, and Bordeaux was ruled from England for three hundred years. She backed her sons in a rebellion against Henry, and he kept her a prisoner for sixteen years. She outlived him and most of their children, and died in 1204, at about eighty.',
    ['A BBC discussion with historians follows Eleanor from Bordeaux to the thrones of France and England.',
     'And Eleanor of Aquitaine: A Life, by Alison Weir, is a readable biography.'],
    lead='Here are two ways into her long life.'),
    'New first chapter.')
replace_start('queens', 'Joanna I',
              'Joanna inherited the kingdom of Naples in 1343, when she was sixteen, from her grandfather, King Robert.',
              'Joanna, nearly two centuries later, ruled a kingdom in her own right. She inherited Naples in 1343, when she was sixteen, from her grandfather, King Robert.',
              'First sentence changed to link back to Eleanor.')
drop('queens', 'Caroline Matilda', 'Dropped to stay at ten chapters. She was a queen consort, not a ruler, and the chapter is mostly about Struensee.')

# ---------------------------------------------------------------- Writers’ cities
T['writers']['dates'] = '1571–1996'
intro('writers', 1, 'This thread runs in date order, from Montaigne in his tower near Bordeaux in the 1570s to a Nobel Prize for a Kraków poet in 1996. Each stop is one writer and the building or street most tied to them.')
insert('writers', 'Cervantes in jail', ch(
    'Bordeaux', '1571–1592', 'Montaigne’s tower', 'Montaigne',
    'Château de Montaigne - tower - library - inscriptions (26927249415).jpg',
    ['jmj3WWe8UpMUgn1R3QNNq', '6kufz3Z74NsMujyzQuouJ3'],
    'Michel de Montaigne was born in 1533 at his family’s château east of Bordeaux, and he served for years as a judge in the city. In 1571, at thirty-eight, he retired to a round tower on the estate, lined with a thousand books, to read and think. He had his favorite sayings painted on the ceiling beams. There he began writing short pieces about whatever was on his mind: friendship, cannibals, cruelty, his kidney stones, and how to die. He called them essais, which means attempts, and the word gave us the essay. In the middle of it all, the city called him back, and he served two terms as mayor of Bordeaux.',
    ['A BBC discussion with historians explains who he was, and why his essays still feel modern.',
     'And The Complete Essays are best read the way he wrote them, a few pages at a time.'],
    lead='Here are two ways to meet Montaigne.'),
    'New first chapter.')
replace_start('writers', 'Cervantes in jail',
              'Miguel de Cervantes had a hard life before he became famous.',
              'Across the Pyrenees, in Spain, Miguel de Cervantes had a much harder life before he became famous.',
              'First sentence changed to link back to Montaigne.')
drop('writers', 'Ibsen comes home', 'Dropped to stay at ten chapters. It had one story.')

# ---------------------------------------------------------------- Songs of longing
insert('songs-of-longing', 'One song, played everywhere', ch(
    'Sarajevo', 'Sevdalinka', 'Love songs from the old houses', 'Sevdalinka',
    'Baščaršija 2014.jpg',
    ['5U3SZhw59buXaOaPF8Oa2b'],
    'In Sarajevo, the song of longing is the sevdalinka. Its name comes from sevdah, a Turkish word, borrowed from Arabic, for a love that aches. The songs grew up under Ottoman rule, sung by women in the walled courtyards of the old houses and by men in the coffeehouses, often to the saz, a long-necked lute. They are slow and ornamented, and most of them are about a love that cannot be had. In the 1900s the accordion took over, and singers such as Himzo Polovina carried the songs onto Yugoslav radio. In 2024 UNESCO added sevdalinka to its list of intangible heritage. A small museum of the music, the House of Sevdah, is in an old house near the Baščaršija, the old market.',
    ['To hear the songs and the place they come from, there is UNESCO’s short film about sevdalinka.']),
    'New chapter, between Naples and Budapest.')

# ---------------------------------------------------------------- Art Nouveau
insert('art-nouveau', 'Mucha comes home', ch(
    'Riga', '1899–1914', 'A third of the city', 'Riga',
    'Riga - Elizabetes Iela 10b, 1903.JPG',
    ['5qGxhLOHQivLHGC5avPpsJ', 'F7wrxU4JQwcfVoRGS7flS'],
    'Riga, a Baltic port then in the Russian empire, was growing faster than almost any city in Europe around 1900. Its merchants built hundreds of apartment houses in the new style, and today about a third of the buildings in the city center are Art Nouveau. The wildest are on Alberta iela, a short street near the old town. Many of them were designed by Mikhail Eisenstein, a city engineer, whose facades are crowded with screaming faces, sphinxes, and peacocks. His son, Sergei, became one of the great film directors of the Soviet Union. Other Riga architects took the style in a different direction, using folk patterns and rough stone to build something they felt was Latvian.',
    ['A HENI Talks lecture explains how a building boom gave Riga so many of these buildings.',
     'And a short walking tour goes from the art museum to Alberta iela, past the most famous facades.'],
    lead='Here are two ways into Riga’s Art Nouveau.'),
    'New chapter, between Vienna and Prague.')

# ---------------------------------------------------------------- Modern architecture
insert('modern-architecture', 'The Barbican and Lloyd’s', ch(
    'Porto', '1963–2006', 'Álvaro Siza', 'Siza',
    'Casa de chá da boa nova.jpg',
    ['6wZac9oJFufx0KxTXa4EUZ', '6BbkDBJywgJRhGiUcVpqu1', 'utyZjfex7S4lCkM7ZRj9C'],
    'In Portugal, modern architecture came later, and more quietly. Álvaro Siza studied at the architecture school in Porto and opened his own office in the city. In 1963, when he was barely thirty, he finished a tea house on the rocks at Leça da Palmeira, just north of Porto. Its low rooms of concrete and wood sit between the boulders, so the sea fills every window. After the revolution of 1974, which ended Portugal’s dictatorship, he designed housing for families from the city’s cramped workers’ courtyards. At Bouça, building stopped after the first phase, and the rows of white houses were finished only in 2006. In 1992 he won the Pritzker Prize, architecture’s highest award. He also designed the school where he had studied, a row of white buildings above the river Douro.',
    ['An architecture podcast explains his work and his long tie to the city’s architecture school.',
     'A short film visits the tea house at Leça da Palmeira, which is now a restaurant.',
     'And another tells how the Bouça housing waited thirty years to be finished.'],
    lead='Here are three ways into Siza’s Porto.'),
    'New chapter, between Copenhagen and London.')

# ---------------------------------------------------------------- Olympic cities
intro('olympics', 1, 'This thread follows the Games through eight cities, in date order.')
insert('olympics', 'The city rebuilt', ch(
    'Sarajevo', '1984', 'Sarajevo 1984', 'Sarajevo, 1984',
    'Sarajevo Zetra Hall.jpg',
    ['7rDeAFoH1N7cYivD8iyOkn', '3AeNZ3PxeI8YSD4zgu9CYb'],
    'In 1984 the Winter Games went to Sarajevo, in Yugoslavia, the first Winter Games held in a communist country. The city built a new ice hall, Zetra, and a bobsleigh track on Mount Trebević, the mountain above the city. The Games went well, and people in Sarajevo still remember them fondly. The best-known moment came in the ice dance, when the British pair Jayne Torvill and Christopher Dean skated to Ravel’s Boléro and every judge gave them perfect marks for artistic impression. Eight years later, Sarajevo was under siege. Zetra was shelled and burned, and Bosnian Serb forces used the bobsleigh track as a firing position. The hall has been rebuilt, and the track is covered in graffiti.',
    ['The Olympic channel has Torvill and Dean’s Boléro, the best-known performance of those Games.',
     'And a video visits the abandoned bobsleigh track on Mount Trebević.'],
    lead='Here are two ways to see the Games and what came after.'),
    'New chapter, between Munich and Barcelona.')

# ---------------------------------------------------------------- checks + write
for t in threads:
    assert len(t['chapters']) <= 10, (t['slug'], len(t['chapters']))
import os
os.makedirs('data/drafts', exist_ok=True)
json.dump(threads, open(OUT, 'w'), ensure_ascii=False, indent=2)
json.dump(changes, open('data/drafts/changes.json', 'w'), ensure_ascii=False, indent=1)
print(len(changes), 'changes;', sum(1 for c in changes if c[1] == 'new'), 'new chapters')
