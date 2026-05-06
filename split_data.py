import re

with open("base-datos-salud.js", "r") as f:
    content = f.read()

# Define the regex to capture each const array and BARRIOS_GRANADA.
arrays = ["HOSPITALES", "CLINICAS", "LABORATORIOS", "FARMACIAS", "MEDICAMENTOS", "SINTOMAS", "EMERGENCIAS", "BARRIOS_GRANADA"]

data_content = ""
new_content = content

for arr in arrays:
    pattern = r"(//.*?\n)*const " + arr + r" = \[[\s\S]*?\n\];"
    match = re.search(pattern, content)
    if match:
        data_content += match.group(0) + "\n\n"
        new_content = new_content.replace(match.group(0), "")

with open("data.js", "w") as f:
    f.write("/* Datos desacoplados de base-datos-salud.js */\n\n")
    f.write(data_content)

with open("base-datos-salud.js", "w") as f:
    f.write(new_content)
