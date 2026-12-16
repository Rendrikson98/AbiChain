# package-distribution Specification

## Purpose

Define como os pacotes da biblioteca são carregados pelos projetos que os usam, em ESM e em CommonJS, e qual a versão mínima de Node suportada.

## Requirements

### Requirement: Carregamento por ESM e CommonJS
O sistema SHALL permitir que cada pacote publicado da biblioteca seja carregado tanto por `import` (ESM) quanto por `require` (CommonJS), entregando nos dois casos a mesma instância do módulo, sem duplicar classes ou estado.

#### Scenario: Projeto CommonJS usa a biblioteca
- **GIVEN** um projeto CommonJS em Node na versão mínima suportada ou superior
- **WHEN** ele carrega o core, um adaptador e o handler REST com `require` e executa deploy e leitura em um nó
- **THEN** as operações funcionam como em um projeto ESM, com os mesmos valores normalizados

#### Scenario: Mesma classe de erro nos dois modos
- **WHEN** um mesmo processo obtém `ChainError` por `import` e por `require`
- **THEN** as duas referências são a mesma classe, e `instanceof` funciona com erros lançados por qualquer um dos caminhos

### Requirement: Versão mínima de Node declarada
O sistema SHALL declarar em cada pacote a versão mínima de Node suportada, no campo `engines` e na documentação, de modo que o gerenciador de pacotes possa avisar quem instala em uma versão anterior.

#### Scenario: Instalação em versão anterior
- **WHEN** um projeto instala um pacote da biblioteca em uma versão de Node abaixo da mínima declarada
- **THEN** o gerenciador de pacotes encontra a restrição no campo `engines` do pacote
