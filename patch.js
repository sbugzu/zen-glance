const fs = require('fs');
const packageJsonParams = JSON.parse(fs.readFileSync('package.json', 'utf8'));
if (!packageJsonParams.manifest.permissions.includes('cookies')) {
    packageJsonParams.manifest.permissions.push('cookies');
    fs.writeFileSync('package.json', JSON.stringify(packageJsonParams, null, 2));
    console.log("Added cookies permission");
}
