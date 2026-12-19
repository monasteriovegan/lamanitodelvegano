import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  getNavidadCoverProducts,
  getNavidadProducts,
  NAVIDAD_BOMBONES_15_IMAGE,
} from '../src/lib/catalog/navidad.ts';

const product = (slug: string, name = slug) => ({
  id: slug,
  slug,
  nombre: name,
  descripcion: null,
  precio: 0,
  precio_anterior: null,
  costo: null,
  categoria: null,
  emoji: null,
  etiqueta: null,
  etiqueta_label: null,
  color_fondo: null,
  imagen_url: `/products/${slug}.jpg`,
  destacado: false,
  maneja_stock: false,
  stock: null,
  gluten_free: false,
  nut_free: false,
  disponibilidad: null,
  gramaje: null,
  variedades: null,
  activo: true,
}) as any;

test('la portada navideña muestra caja de 15 bombones y no reemplaza el espacio con Brigadeiros', () => {
  const products = [
    product('brigadeiros-trufas-surtidos', 'Brigadeiros & Trufas surtidos'),
    product('promocion-24-bombones', 'Bombones artesanales'),
    product('casita-navidena-vegana', 'Casita Navideña Vegana'),
  ];

  const cover = getNavidadCoverProducts(products);
  const bombones = cover.find((item) => item.slug === 'promocion-24-bombones');

  assert.ok(bombones);
  assert.equal(bombones.nombre, 'Caja de 15 Bombones');
  assert.equal(bombones.imagen_url, NAVIDAD_BOMBONES_15_IMAGE);
  assert.equal(cover.some((item) => item.slug === 'brigadeiros-trufas-surtidos'), false);
});

test('Brigadeiros sigue disponible en el catálogo navideño general', () => {
  const products = [product('brigadeiros-trufas-surtidos')];
  assert.equal(getNavidadProducts(products).some((item) => item.slug === 'brigadeiros-trufas-surtidos'), true);
});
