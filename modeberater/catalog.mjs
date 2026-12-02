const hm = article => `https://www2.hm.com/de_de/productpage.${article}.html`;
const zalando = slug => `https://www.zalando.de/${slug}.html`;

// Prices are reference values in cents, recorded from the product pages on 2 December 2026.
export const catalog = [
    { id: 'stripe', slot: 'top', name: 'Pinstripe shirt', brand: 'Pier One', shop: 'Zalando', color: 'Black', price: 2999, illustration: 0, url: zalando('pier-one-by-zalando-hemd-black-pi922d0kq-q11'), fit: { everyday: 1, office: 2, dinner: 3 }, styles: ['minimal', 'refined'] },
    { id: 'poplin', slot: 'top', name: 'Poplin shirt', brand: 'H&M Atelier', shop: 'H&M', color: 'Light blue', price: 5999, illustration: 1, url: hm('1370080001'), fit: { everyday: 1, office: 3, dinner: 2 }, styles: ['minimal', 'refined'] },
    { id: 'polo', slot: 'top', name: 'Knit polo shirt', brand: 'H&M', shop: 'H&M', color: 'Light beige', price: 3499, illustration: 2, url: hm('1341522003'), fit: { everyday: 3, office: 2, dinner: 2 }, styles: ['casual', 'refined'] },
    { id: 'knit', slot: 'top', name: 'Fine-knit sweater', brand: 'H&M', shop: 'H&M', color: 'Black', price: 2499, illustration: 3, url: hm('1341528001'), fit: { everyday: 3, office: 2, dinner: 2 }, styles: ['minimal', 'casual'] },
    { id: 'black-chino', slot: 'bottom', name: 'Cotton chinos', brand: 'H&M', shop: 'H&M', color: 'Black', price: 2999, illustration: 4, url: hm('1341417002'), fit: { everyday: 2, office: 2, dinner: 3 }, styles: ['minimal', 'casual'] },
    { id: 'navy-chino', slot: 'bottom', name: 'Straight-leg cotton chinos', brand: 'Arket', shop: 'H&M', color: 'Dark blue', price: 6900, illustration: 5, url: hm('1293694002'), fit: { everyday: 2, office: 3, dinner: 3 }, styles: ['refined'] },
    { id: 'beige-chino', slot: 'bottom', name: 'Slim-fit chinos', brand: 'H&M', shop: 'H&M', color: 'Beige', price: 2999, illustration: 6, url: hm('1019838002'), fit: { everyday: 2, office: 3, dinner: 2 }, styles: ['minimal', 'refined'] },
    { id: 'jeans', slot: 'bottom', name: 'Straight-leg jeans', brand: 'H&M', shop: 'H&M', color: 'Dark blue', price: 3999, illustration: 7, url: hm('1314217011'), fit: { everyday: 3, office: 1, dinner: 1 }, styles: ['minimal', 'casual'] },
    { id: 'loafer', slot: 'shoes', name: 'Penny loafers', brand: 'Pier One', shop: 'Zalando', color: 'Black', price: 3999, illustration: 8, url: zalando('pier-one-slipper-black-pi912c0gt-q11'), fit: { everyday: 1, office: 3, dinner: 3 }, styles: ['minimal', 'refined'] },
    { id: 'derby', slot: 'shoes', name: 'Derby shoes', brand: 'Pier One', shop: 'Zalando', color: 'Black', price: 3499, illustration: 9, url: zalando('pier-one-business-schnuerer-black-pi912m0d3-q11'), fit: { everyday: 0, office: 3, dinner: 3 }, styles: ['refined'] },
    { id: 'sneaker', slot: 'shoes', name: 'Low-top sneakers', brand: 'Pier One', shop: 'Zalando', color: 'White', price: 2999, illustration: 10, url: zalando('pier-one-sneaker-low-white-pi912o057-a11'), fit: { everyday: 3, office: 1, dinner: 1 }, styles: ['minimal', 'casual'] },
    { id: 'boots', slot: 'shoes', name: 'Chelsea boots', brand: 'Bottesini', shop: 'Deichmann', color: 'Brown', price: 4999, illustration: 11, url: 'https://www.deichmann.com/de-de/p/bottesini-chelsea-boots-braun-157608', fit: { everyday: 2, office: 2, dinner: 2 }, styles: ['casual', 'refined'] },
];
